import { z } from "zod";
import { decodeImage } from "./images";
import {
  ServiceError,
  type Completion,
  type OutputSchema,
  type ProviderConfig,
} from "./protocol";

const API = "https://api.giga.chat/v1";
const OAUTH = "https://ngw.devices.sberbank.ru:9443/api/v2/oauth";

// workerd accepts "manual" and "follow". Handle 3xx ourselves so that
// Authorization headers and uploaded files never follow redirects.
async function gigaRequest(
  url: string,
  init: RequestInit,
  fetcher: typeof fetch,
  timeoutMs = 60_000,
) {
  const stage = url === OAUTH ? "авторизации" : "API";
  const operation =
    url === OAUTH
      ? "авторизации"
      : url === API + "/files"
        ? "загрузки фотографии"
        : url.endsWith("/delete")
          ? "удаления фотографии"
          : url === API + "/chat/completions"
            ? "ответа модели"
            : "получения списка моделей";
  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetcher(url, {
      ...init,
      redirect: "manual",
      signal,
    });
  } catch {
    if (signal.aborted)
      throw new ServiceError(
        504,
        `Истекло время ожидания ${operation} GigaChat.`,
      );
    throw new ServiceError(
      502,
      `Сервер «Шага» не смог соединиться с сервером ${stage} GigaChat. Проверьте доступность сети и доверие к сертификату на сервере.`,
    );
  }
  if (response.status >= 300 && response.status < 400)
    throw new ServiceError(
      502,
      `Сервер ${stage} GigaChat вернул перенаправление. Запрос остановлен.`,
    );
  if ([525, 526].includes(response.status))
    throw new ServiceError(
      502,
      `Не удалось подтвердить TLS-соединение с сервером ${stage} GigaChat.`,
    );
  return response;
}

// Check the same path used for real traffic, without credentials or generation.
export async function checkGigaNetwork() {
  const [oauth, models] = await Promise.all([
    gigaRequest(
      OAUTH,
      {
        method: "POST",
        body: new URLSearchParams({ scope: "GIGACHAT_API_PERS" }),
      },
      fetch,
    ),
    gigaRequest(API + "/models", {}, fetch),
  ]);
  return { oauth: oauth.status, models: models.status };
}
const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_at: z.number().finite().positive(),
});
const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          role: z.literal("assistant"),
          content: z.string().nullable().optional(),
          functions_state_id: z.string().optional(),
          function_call: z
            .object({
              name: z.string().min(1),
              arguments: z.union([
                z.record(z.string(), z.unknown()),
                z.string(),
              ]),
            })
            .optional(),
        }),
        finish_reason: z.string(),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: z.number().optional(),
      completion_tokens: z.number().optional(),
    })
    .optional(),
});

export function normalizeAuthorizationKey(value: string) {
  const key = value.trim().replace(/^Basic\s+/i, "");
  if (key.length > 2048 || !/^[A-Za-z0-9+/]+={0,2}$/.test(key))
    throw new ServiceError(
      400,
      "Нужен Authorization key из Studio, а не Access token или Client Secret.",
    );
  let decoded: string;
  try {
    decoded = atob(key);
  } catch {
    throw new ServiceError(400, "Ключ авторизации имеет неверный формат.");
  }
  if (!/^[^:\s]+:[^\s]+$/.test(decoded))
    throw new ServiceError(
      400,
      "Скопируйте Authorization key целиком из Studio.",
    );
  return key;
}

export function createGigaChatClient(
  config: ProviderConfig,
  fetcher: typeof fetch = fetch,
) {
  // Request-local only. Keys and access tokens are never logged or written to storage.
  let token: { value: string; expires: number } | undefined;
  async function request(url: string, init: RequestInit, timeoutMs?: number) {
    const response = await gigaRequest(url, init, fetcher, timeoutMs);
    if (!response.ok) {
      if (response.status === 401)
        throw new ServiceError(
          502,
          "GigaChat не принял ключ. Проверьте Authorization key в настройках подключения.",
        );
      if ([402, 429].includes(response.status))
        throw new ServiceError(
          503,
          "GigaChat ограничил запросы или исчерпана бесплатная квота. Платный провайдер автоматически не подключается.",
        );
      if (response.status === 403)
        throw new ServiceError(
          502,
          "GigaChat отклонил доступ. Проверьте Freemium, доступ к модели и сетевые ограничения сервиса.",
        );
      throw new ServiceError(
        502,
        "GigaChat отклонил запрос. Проверьте параметры модели и попробуйте снова.",
      );
    }
    return response;
  }
  async function accessToken() {
    if (token && token.expires > Date.now() + 60000) return token.value;
    const response = await request(OAUTH, {
      method: "POST",
      headers: {
        Authorization: `Basic ${normalizeAuthorizationKey(config.apiKey)}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        RqUID: crypto.randomUUID(),
      },
      body: "scope=GIGACHAT_API_PERS",
    });
    let parsed: z.infer<typeof tokenSchema>;
    try {
      parsed = tokenSchema.parse(await response.json());
    } catch {
      throw new ServiceError(
        502,
        "GigaChat вернул некорректный ответ авторизации.",
      );
    }
    // Current API returns Unix milliseconds; tolerate seconds for compatible revisions.
    const expires =
      parsed.expires_at < 1e12 ? parsed.expires_at * 1000 : parsed.expires_at;
    if (expires <= Date.now())
      throw new ServiceError(502, "GigaChat вернул истёкший токен доступа.");
    token = { value: parsed.access_token, expires };
    return token.value;
  }
  async function authorized(
    path: string,
    init: RequestInit = {},
    timeoutMs?: number,
  ) {
    return request(
      API + path,
      {
        ...init,
        headers: {
          ...Object.fromEntries(new Headers(init.headers)),
          Authorization: `Bearer ${await accessToken()}`,
        },
      },
      timeoutMs,
    );
  }
  async function complete(
    body: Record<string, unknown>,
    schema?: OutputSchema,
  ): Promise<Completion> {
    const uploaded: string[] = [];
    let failure: unknown;
    let result: Completion | undefined;
    try {
      const source = body.messages as Record<string, unknown>[];
      if (!Array.isArray(source))
        throw new ServiceError(400, "Не задан контекст проверки");
      const messages: Record<string, unknown>[] = [];
      const names = new Map<string, string>();
      for (const m of source) {
        if (m.role === "tool") {
          const name = names.get(String(m.tool_call_id));
          if (!name)
            throw new ServiceError(502, "Нарушен порядок вызовов инструментов");
          messages.push({ role: "function", name, content: m.content });
          continue;
        }
        const item: Record<string, unknown> = {
          role: m.role,
          content: m.content ?? "",
        };
        if (
          m.role === "assistant" &&
          Array.isArray(m.tool_calls) &&
          m.tool_calls.length
        ) {
          if (m.tool_calls.length !== 1)
            throw new ServiceError(
              502,
              "Для этого подключения поддержан один вызов функции за шаг",
            );
          const call = m.tool_calls[0] as {
            id: string;
            function: { name: string; arguments: string };
          };
          names.set(call.id, call.function.name);
          item.function_call = {
            name: call.function.name,
            arguments: JSON.parse(call.function.arguments),
          };
          if (m.functions_state_id)
            item.functions_state_id = m.functions_state_id;
        }
        if (Array.isArray(m.content)) {
          const parts = m.content as {
            type: string;
            text?: string;
            image_url?: { url?: string };
          }[];
          item.content = parts
            .filter((p) => p.type === "text")
            .map((p) => p.text)
            .join("\n");
          const images = parts.filter((p) => p.type === "image_url");
          if (images.length > 1)
            throw new ServiceError(400, "Загрузите одну фотографию решения");
          for (const part of images) {
            const image = decodeImage(part.image_url?.url ?? "");
            if (image.mime === "image/webp")
              throw new ServiceError(
                400,
                "Для GigaChat нужен JPEG или PNG. Загрузите фото ещё раз: WebP преобразуется в PNG в браузере.",
              );
            const form = new FormData();
            form.append("purpose", "general");
            form.append(
              "file",
              new Blob([image.bytes], { type: image.mime }),
              `solution.${image.extension}`,
            );
            const response = await authorized("/files", {
              method: "POST",
              body: form,
            });
            let file: { id: string };
            try {
              file = z
                .object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/) })
                .parse(await response.json());
            } catch {
              throw new ServiceError(
                502,
                "GigaChat не подтвердил идентификатор загрузки. Удаление временного фото не удалось подтвердить; проверьте файлы в Studio.",
              );
            }
            uploaded.push(file.id);
            item.attachments = [file.id];
          }
        }
        // GigaChat expects a single leading system message.
        if (item.role === "system" && messages.at(-1)?.role === "system")
          messages.at(-1)!.content =
            String(messages.at(-1)!.content) + "\n\n" + String(item.content);
        else messages.push(item);
      }
      const tools = (body.tools ?? []) as {
        function: Record<string, unknown>;
      }[];
      const payload: Record<string, unknown> = {
        model: config.model,
        messages,
        max_tokens: 4000,
        temperature: 0.1,
        stream: false,
      };
      if (tools.length) {
        payload.functions = tools.map((t) => t.function);
        payload.function_call = "auto";
      } else payload.function_call = "none";
      if (schema)
        payload.response_format = { type: "json_schema", schema, strict: true };
      const response = await authorized(
        "/chat/completions",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(payload),
        },
        uploaded.length ? 150_000 : undefined,
      );
      let parsed: z.infer<typeof responseSchema>;
      try {
        parsed = responseSchema.parse(await response.json());
      } catch {
        throw new ServiceError(
          502,
          "GigaChat вернул некорректный ответ. Оценка не создана.",
        );
      }
      result = {
        choices: parsed.choices.map((c) => ({
          message: {
            role: "assistant",
            content: c.message.content ?? null,
            ...(c.message.functions_state_id
              ? { functions_state_id: c.message.functions_state_id }
              : {}),
            ...(c.message.function_call
              ? {
                  tool_calls: [
                    {
                      id: c.message.functions_state_id ?? crypto.randomUUID(),
                      type: "function" as const,
                      function: {
                        name: c.message.function_call.name,
                        arguments:
                          typeof c.message.function_call.arguments === "string"
                            ? c.message.function_call.arguments
                            : JSON.stringify(c.message.function_call.arguments),
                      },
                    },
                  ],
                }
              : {}),
          },
          finish_reason:
            c.finish_reason === "function_call"
              ? "tool_calls"
              : c.finish_reason,
        })),
        usage: parsed.usage,
      };
    } catch (error) {
      failure = error;
    }
    let cleanupFailed = false;
    for (const id of uploaded)
      try {
        await authorized(`/files/${id}/delete`, { method: "POST" });
      } catch {
        cleanupFailed = true;
      }
    if (failure) {
      if (cleanupFailed)
        throw new ServiceError(
          502,
          "Распознавание не завершено; удаление временного файла GigaChat не удалось подтвердить. Проверьте хранилище файлов в Studio.",
        );
      throw failure;
    }
    if (!result) throw new ServiceError(502, "GigaChat не вернул результат");
    if (cleanupFailed)
      result.cleanupWarning =
        "Не удалось подтвердить удаление временного изображения из GigaChat. Проверьте хранилище файлов в Studio.";
    return result;
  }
  async function checkConnection() {
    const response = await authorized("/models");
    let parsed: { data: { id: string }[] };
    try {
      parsed = z
        .object({ data: z.array(z.object({ id: z.string() })) })
        .parse(await response.json());
    } catch {
      throw new ServiceError(
        502,
        "GigaChat вернул некорректный список моделей. Ключ не сохранён.",
      );
    }
    if (
      !parsed.data.some(
        (m) => m.id === config.model || m.id.startsWith(config.model + ":"),
      )
    )
      throw new ServiceError(
        503,
        "Выбранная модель недоступна этому ключу GigaChat.",
      );
    return { ok: true };
  }
  return { complete, checkConnection };
}

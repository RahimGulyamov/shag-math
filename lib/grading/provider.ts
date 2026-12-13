import { createGigaChatClient, normalizeAuthorizationKey } from "./gigachat";
import {
  ServiceError,
  type ProviderConfig,
  type Completion,
  type OutputSchema,
} from "./protocol";
export { ServiceError, type ProviderConfig, type Completion } from "./protocol";

export function gigaChatConfig(
  env: Record<string, unknown>,
  key: string,
): ProviderConfig {
  if (env.GIGACHAT_FREEMIUM_CONFIRMED !== "true")
    throw new ServiceError(
      503,
      "Сначала подтвердите Freemium в Studio. Платные пакеты не подключаются.",
    );
  const model =
    typeof env.LLM_MODEL === "string" ? env.LLM_MODEL : "GigaChat-2-Max";
  const visionModel =
    typeof env.LLM_VISION_MODEL === "string"
      ? env.LLM_VISION_MODEL
      : "GigaChat-2-Max";
  const allowed = ["GigaChat-2", "GigaChat-2-Pro", "GigaChat-2-Max"];
  if (!allowed.includes(model) || !allowed.includes(visionModel))
    throw new ServiceError(
      503,
      "Модель не входит в список моделей учебного подключения GigaChat.",
    );
  return {
    provider: "gigachat",
    apiKey: normalizeAuthorizationKey(key),
    model,
    visionModel,
    baseUrl: "https://api.giga.chat/v1",
  };
}
export function providerConfig(
  env: Record<string, unknown>,
): ProviderConfig | null {
  if (env.LLM_PROVIDER === "gigachat") {
    return typeof env.GIGACHAT_AUTH_KEY === "string" && env.GIGACHAT_AUTH_KEY
      ? gigaChatConfig(env, env.GIGACHAT_AUTH_KEY)
      : null;
  }
  if (env.LLM_PROVIDER && env.LLM_PROVIDER !== "openai")
    throw new ServiceError(503, "Неизвестный провайдер модели");
  if (
    typeof env.LLM_API_KEY !== "string" ||
    !env.LLM_API_KEY ||
    typeof env.LLM_MODEL !== "string" ||
    !env.LLM_MODEL
  )
    return null;
  const baseUrl =
    typeof env.LLM_BASE_URL === "string" && env.LLM_BASE_URL
      ? env.LLM_BASE_URL
      : "https://api.openai.com/v1";
  const url = new URL(baseUrl);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new ServiceError(503, "Некорректная серверная настройка провайдера");
  return {
    apiKey: env.LLM_API_KEY,
    model: env.LLM_MODEL,
    baseUrl: baseUrl.replace(/\/$/, ""),
    visionModel:
      typeof env.LLM_VISION_MODEL === "string"
        ? env.LLM_VISION_MODEL
        : undefined,
  };
}

async function completeOpenAI(
  config: ProviderConfig,
  body: Record<string, unknown>,
  fetcher: typeof fetch = fetch,
): Promise<Completion> {
  let response: Response;
  try {
    response = await fetcher(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.model,
        max_completion_tokens: 4000,
        ...body,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    throw new ServiceError(
      502,
      "Модель не ответила вовремя. Попробуйте ещё раз; оценка не сохранена.",
    );
  }
  if (!response.ok)
    throw new ServiceError(
      502,
      response.status === 429
        ? "Достигнут лимит провайдера. Попробуйте позже."
        : "Провайдер отклонил запрос. Проверьте ключ, модель и совместимость API в настройках сервера.",
    );
  const result = (await response.json()) as Completion;
  if (!result.choices?.[0]?.message)
    throw new ServiceError(
      502,
      "Провайдер вернул пустой ответ. Оценка не сохранена.",
    );
  return result;
}

export function createProviderClient(
  config: ProviderConfig,
  fetcher: typeof fetch = fetch,
) {
  if (config.provider === "gigachat")
    return createGigaChatClient(config, fetcher);
  return {
    complete: (body: Record<string, unknown>, _schema?: OutputSchema) =>
      completeOpenAI(config, body, fetcher),
  };
}
export async function complete(
  config: ProviderConfig,
  body: Record<string, unknown>,
  fetcher: typeof fetch = fetch,
  schema?: OutputSchema,
) {
  return createProviderClient(config, fetcher).complete(body, schema);
}

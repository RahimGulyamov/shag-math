import { ZodError } from "zod";
import { ServiceError } from "./grading/provider";
export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export function requireOwner(request: Request) {
  const owner = request.headers.get("oai-authenticated-user-id");
  if (!owner)
    throw new ServiceError(
      401,
      "Войдите, чтобы сохранять решения и получать AI-проверку.",
    );
  return owner;
}
export function sameOrigin(request: Request) {
  const origin = request.headers.get("Origin");
  if (!origin || origin !== new URL(request.url).origin)
    throw new ServiceError(403, "Запрос должен быть отправлен из приложения.");
}
export async function readJson(
  request: Request,
  maxBytes = 100_000,
): Promise<unknown> {
  if (!request.headers.get("Content-Type")?.includes("application/json"))
    throw new ServiceError(415, "Ожидается JSON");
  if (Number(request.headers.get("Content-Length")) > maxBytes)
    throw new ServiceError(413, "Слишком большой запрос");
  if (!request.body) throw new ServiceError(400, "Пустой запрос");
  const reader = request.body.getReader();
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new ServiceError(413, "Слишком большой запрос");
      }
      chunks.push(value);
    }
    const body = new Uint8Array(bytes);
    let offset = 0;
    for (const c of chunks) {
      body.set(c, offset);
      offset += c.length;
    }
    try {
      return JSON.parse(new TextDecoder().decode(body));
    } catch {
      throw new ServiceError(400, "Некорректный JSON");
    }
  } finally {
    reader.releaseLock();
  }
}
export async function guarded(fn: () => Promise<Response>) {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof ServiceError)
      return json({ error: error.message }, error.status);
    if (error instanceof ZodError)
      return json(
        { error: "Проверьте заполнение полей и размер решения." },
        400,
      );
    return json(
      { error: "Не удалось выполнить запрос. Попробуйте ещё раз." },
      500,
    );
  }
}

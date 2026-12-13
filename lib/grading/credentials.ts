import { z } from "zod";
import { ServiceError, gigaChatConfig, providerConfig } from "./provider";
import { createGigaChatClient, normalizeAuthorizationKey } from "./gigachat";

type RuntimeEnv = Record<string, unknown> & { DB?: D1Database };
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (value: string) =>
  Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
const aad = (owner: string) =>
  new TextEncoder().encode(`shag:gigachat:v1:${owner}`);

async function encryptionKey(master: unknown) {
  try {
    if (typeof master !== "string") throw new Error();
    const bytes = decode(master);
    if (bytes.length !== 32) throw new Error();
    return await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
  } catch {
    throw new ServiceError(
      503,
      "Защищённое хранение ключей ещё не настроено на сервере.",
    );
  }
}

export async function sealCredential(
  value: string,
  owner: string,
  master: unknown,
) {
  const key = await encryptionKey(master);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(owner) },
    key,
    new TextEncoder().encode(value),
  );
  return JSON.stringify({
    v: 1,
    iv: encode(iv),
    data: encode(new Uint8Array(encrypted)),
  });
}
export async function openCredential(
  sealed: string,
  owner: string,
  master: unknown,
) {
  const key = await encryptionKey(master);
  try {
    const parsed = z
      .object({ v: z.literal(1), iv: z.string(), data: z.string() })
      .strict()
      .parse(JSON.parse(sealed));
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: decode(parsed.iv), additionalData: aad(owner) },
      key,
      decode(parsed.data),
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new ServiceError(
      503,
      "Не удалось прочитать сохранённое подключение. Введите Authorization key заново в настройках.",
    );
  }
}

export function credentialSetupAvailable(env: RuntimeEnv) {
  return (
    env.LLM_PROVIDER === "gigachat" &&
    env.GIGACHAT_FREEMIUM_CONFIRMED === "true" &&
    !!env.DB &&
    typeof env.GIGACHAT_CREDENTIAL_ENCRYPTION_KEY === "string"
  );
}
export async function runtimeConfig(env: RuntimeEnv, owner?: string | null) {
  const shared = providerConfig(env);
  if (shared || env.LLM_PROVIDER !== "gigachat" || !owner || !env.DB)
    return shared;
  const row = await env.DB.prepare(
    "SELECT sealed_key FROM provider_credentials WHERE owner = ? AND provider = 'gigachat'",
  )
    .bind(owner)
    .first<{ sealed_key: string }>();
  if (!row) return null;
  return gigaChatConfig(
    env,
    await openCredential(
      row.sealed_key,
      owner,
      env.GIGACHAT_CREDENTIAL_ENCRYPTION_KEY,
    ),
  );
}
export async function connectGigaChat(
  env: RuntimeEnv,
  owner: string,
  authorizationKey: string,
  fetcher: typeof fetch = fetch,
) {
  if (!credentialSetupAvailable(env))
    throw new ServiceError(
      503,
      "Защищённое подключение GigaChat ещё не подготовлено.",
    );
  const normalized = normalizeAuthorizationKey(authorizationKey);
  // Validate encryption before any external request; verify a new key before replacing the old one.
  const sealed = await sealCredential(
    normalized,
    owner,
    env.GIGACHAT_CREDENTIAL_ENCRYPTION_KEY,
  );
  await createGigaChatClient(
    gigaChatConfig(env, normalized),
    fetcher,
  ).checkConnection();
  await env
    .DB!.prepare(
      "INSERT INTO provider_credentials (owner,provider,sealed_key,created_at) VALUES (?,'gigachat',?,?) ON CONFLICT(owner) DO UPDATE SET provider=excluded.provider,sealed_key=excluded.sealed_key,created_at=excluded.created_at",
    )
    .bind(owner, sealed, new Date().toISOString())
    .run();
  return { connected: true };
}

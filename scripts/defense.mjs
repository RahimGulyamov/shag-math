// The presenter starts this command on the Mac with their local Shag session.
import { randomBytes, randomUUID, webcrypto, createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";

const site = "https://shag-math-rahim.resourcefulbottle4.chatgpt.site";
const local = "http://127.0.0.1:5175";
const dir = new URL("../.sites-runtime/", import.meta.url);
const tokenPath = new URL("defense-host", dir);
const hash = (value) => createHash("sha256").update(value).digest("hex");
await mkdir(dir, { recursive: true, mode: 0o700 });
if (process.argv.includes("--setup")) {
  try {
    await writeFile(tokenPath, randomBytes(32).toString("hex"), {
      flag: "wx",
      mode: 0o600,
    });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
  console.log(
    "DEFENSE_RUNNER_HASH=" + hash((await readFile(tokenPath, "utf8")).trim()),
  );
  process.exit(0);
}
const token = (await readFile(tokenPath, "utf8")).trim();
const login = await fetch(local + "/signin-with-chatgpt?return_to=/settings", {
  redirect: "manual",
});
const cookie = login.headers
  .getSetCookie()
  .map((s) => s.split(";")[0])
  .join("; ");
const localHeaders = {
  Cookie: cookie,
  Origin: local,
  "Content-Type": "application/json",
};
const status = await (
  await fetch(local + "/api/status", { headers: localHeaders })
).json();
if (
  !status.signedIn ||
  !status.configured ||
  !status.visionConfigured ||
  status.provider !== "gigachat" ||
  status.defense
)
  throw new Error(
    "Нужен локальный Шаг с личным подключением GigaChat и распознаванием.",
  );
const session = randomUUID();
const code = randomBytes(16).toString("hex");
const key = await webcrypto.subtle.generateKey(
  {
    name: "RSA-OAEP",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  false,
  ["wrapKey", "unwrapKey"],
);
async function host(action, fields = {}) {
  const r = await fetch(site + "/api/defense/host", {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action, session, ...fields }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) {
    const e = new Error("Сайт ответил HTTP " + r.status);
    e.status = r.status;
    throw e;
  }
  return r.json();
}
await host("start", {
  inviteHash: hash(code),
  publicKey: await webcrypto.subtle.exportKey("jwk", key.publicKey),
});
const invitation = new URL("defense-invitation.txt", dir);
await writeFile(
  invitation,
  site +
    "/settings\nОдноразовый код: " +
    code +
    "\nДействует до " +
    new Date(Date.now() + 90 * 60000).toLocaleTimeString("ru") +
    " на этом Mac.\n",
  { mode: 0o600 },
);
console.log(
  "Сеанс открыт на 90 минут для одного участника. Ссылка и код в .sites-runtime/defense-invitation.txt",
);
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    stopping = true;
  });
async function processJob(job) {
  const env = JSON.parse(job.envelope);
  const aes = await webcrypto.subtle.unwrapKey(
    "raw",
    Buffer.from(env.key, "base64"),
    key.privateKey,
    { name: "RSA-OAEP" },
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
  const ciphertext = Buffer.concat(
    job.parts.map((s) => Buffer.from(s, "base64")),
  );
  const clear = await webcrypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: Buffer.from(env.iv, "base64"),
      additionalData: new TextEncoder().encode(job.id),
    },
    aes,
    ciphertext,
  );
  if (!["grade", "transcribe"].includes(job.kind))
    throw new Error("Неизвестный тип работы.");
  const path = job.kind === "grade" ? "/api/grade?save=no" : "/api/transcribe";
  const r = await fetch(local + path, {
    method: "POST",
    headers: localHeaders,
    body: Buffer.from(clear),
    redirect: "error",
    signal: AbortSignal.timeout(210000),
  });
  return { failed: !r.ok, response: await r.json() };
}
const end = Date.now() + 90 * 60000;
try {
  let errors = 0;
  while (!stopping && Date.now() < end) {
    let job;
    try {
      ({ job } = await host("poll"));
      errors = 0;
    } catch (e) {
      if ([401, 403, 410].includes(e.status) || ++errors >= 15) throw e;
      await sleep(4000);
      continue;
    }
    if (!job) {
      await sleep(2200);
      continue;
    }
    let result;
    try {
      result = await processJob(job);
    } catch {
      result = {
        failed: true,
        response: {
          error:
            "Mac не завершил обработку. Повторите попытку во время сеанса.",
        },
      };
    }
    for (let n = 0; n < 3; n++) {
      try {
        await host("finish", { id: job.id, ...result });
        break;
      } catch (e) {
        if (e.status === 410) break;
        if (n === 2) throw e;
        await sleep(1500);
      }
    }
    console.log(job.kind, result.failed ? "ошибка" : "готово");
  }
} finally {
  try {
    await host("stop");
  } catch {}
  console.log("Сеанс завершён.");
}

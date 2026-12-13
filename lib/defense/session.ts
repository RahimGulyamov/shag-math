import { ServiceError } from "../grading/protocol";

const encode = new TextEncoder();
const minute = 60_000;
const chunkSize = 384 * 1024;
function base64(bytes: Uint8Array) {
  let binary = "";
  for (let start = 0; start < bytes.length; start += 16384)
    binary += String.fromCharCode(...bytes.subarray(start, start + 16384));
  return btoa(binary);
}
export const sessionLifetime = 90 * minute;
export const jobLifetime = 4 * minute;
export async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", encode.encode(value));
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function activeSession(db: D1Database, owner: string) {
  const now = Date.now();
  return db
    .prepare(
      "SELECT id,public_key FROM defense_sessions WHERE owner=? AND expires>? AND seen>?",
    )
    .bind(owner, now, now - minute)
    .first<{ id: string; public_key: string }>();
}
export async function joinSession(db: D1Database, owner: string, code: string) {
  const now = Date.now();
  const joined = await db
    .prepare(
      "UPDATE defense_sessions SET owner=? WHERE invite_hash=? AND (owner IS NULL OR owner=?) AND expires>? AND seen>? RETURNING id",
    )
    .bind(owner, await digest(code), owner, now, now - minute)
    .first();
  if (!joined)
    throw new ServiceError(
      403,
      "Код недействителен, уже использован или Mac отключён.",
    );
}
export async function enqueue(
  db: D1Database,
  session: { id: string; public_key: string },
  kind: "grade" | "transcribe",
  payload: unknown,
) {
  const aes = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt"],
  );
  const rsa = await crypto.subtle.importKey(
    "jwk",
    JSON.parse(session.public_key),
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["wrapKey"],
  );
  const wrapped = new Uint8Array(
    await crypto.subtle.wrapKey("raw", aes, rsa, { name: "RSA-OAEP" }),
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const id = crypto.randomUUID();
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: encode.encode(id) },
      aes,
      encode.encode(JSON.stringify(payload)),
    ),
  );
  const envelope = JSON.stringify({
    key: btoa(String.fromCharCode(...wrapped)),
    iv: btoa(String.fromCharCode(...iv)),
  });
  const now = Date.now();
  const commands = [
    db.prepare("DELETE FROM defense_jobs WHERE deadline<=?").bind(now),
    db
      .prepare(
        `INSERT INTO defense_jobs(id,session_id,kind,state,deadline,envelope)
      SELECT ?,id,?,'queued',?,? FROM defense_sessions WHERE id=? AND used<20 AND expires>? AND seen>?
      AND NOT EXISTS(SELECT 1 FROM defense_jobs WHERE session_id=? AND state IN ('queued','running'))`,
      )
      .bind(
        id,
        kind,
        now + jobLifetime,
        envelope,
        session.id,
        now,
        now - minute,
        session.id,
      ),
  ];
  for (let offset = 0; offset < ciphertext.length; offset += chunkSize) {
    commands.push(
      db
        .prepare(
          "INSERT INTO defense_parts(job_id,seq,bytes) SELECT id,?,? FROM defense_jobs WHERE id=?",
        )
        .bind(
          offset / chunkSize,
          base64(ciphertext.subarray(offset, offset + chunkSize)),
          id,
        ),
    );
  }
  commands.push(
    db
      .prepare(
        "UPDATE defense_sessions SET used=used+1 WHERE id=? AND EXISTS(SELECT 1 FROM defense_jobs WHERE id=?)",
      )
      .bind(session.id, id),
  );
  const results = await db.batch(commands);
  if (!results[1].meta.changes)
    throw new ServiceError(
      409,
      "Сеанс занят, завершён или достиг лимита в 20 запросов.",
    );
  return { jobId: id };
}
export async function takeJob(db: D1Database, session: string) {
  const now = Date.now();
  const updates = await db.batch([
    db.prepare("DELETE FROM defense_jobs WHERE deadline<=?").bind(now),
    db
      .prepare("UPDATE defense_sessions SET seen=? WHERE id=? AND expires>?")
      .bind(now, session, now),
    db
      .prepare(
        `UPDATE defense_jobs SET state='running' WHERE id=(
      SELECT j.id FROM defense_jobs j JOIN defense_sessions s ON s.id=j.session_id
      WHERE s.id=? AND s.expires>? AND j.state='queued' LIMIT 1) RETURNING id,kind,envelope`,
      )
      .bind(session, now),
  ]);
  if (!updates[1].meta.changes)
    throw new ServiceError(410, "Сеанс защиты закончился.");
  const job = updates[2].results[0] as
    | { id: string; kind: string; envelope: string }
    | undefined;
  if (!job) return null;
  const [parts] = await db.batch([
    db
      .prepare(
        "SELECT bytes AS data FROM defense_parts WHERE job_id=? ORDER BY seq",
      )
      .bind(job.id),
    db.prepare("DELETE FROM defense_parts WHERE job_id=?").bind(job.id),
    db.prepare("UPDATE defense_jobs SET envelope=NULL WHERE id=?").bind(job.id),
  ]);
  return {
    ...job,
    parts: parts.results.map((p) => (p as { data: string }).data),
  };
}

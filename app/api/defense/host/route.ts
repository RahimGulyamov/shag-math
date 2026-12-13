import { env } from "cloudflare:workers";
import { z } from "zod";
import { guarded, json, readJson } from "../../../../lib/http";
import {
  digest,
  sessionLifetime,
  takeJob,
} from "../../../../lib/defense/session";
import { ServiceError } from "../../../../lib/grading/protocol";
import type { Attempt } from "../../../../lib/types";
import { attemptStatement } from "../../../../lib/storage";

const session = z.string().uuid();
const start = z.object({
  action: z.literal("start"),
  session,
  inviteHash: z.string().regex(/^[a-f0-9]{64}$/),
  publicKey: z.object({
    kty: z.literal("RSA"),
    e: z.literal("AQAB"),
    n: z.string().regex(/^[a-zA-Z0-9_-]{342}$/),
  }),
});
const command = z.discriminatedUnion("action", [
  start,
  z.object({ action: z.literal("poll"), session }),
  z.object({ action: z.literal("stop"), session }),
  z.object({
    action: z.literal("finish"),
    session,
    id: z.string().uuid(),
    response: z.record(z.string(), z.unknown()),
    failed: z.boolean(),
  }),
]);
export async function POST(request: Request) {
  return guarded(async () => {
    const token = request.headers
      .get("Authorization")
      ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (
      !token ||
      !env.DEFENSE_RUNNER_HASH ||
      (await digest(token)) !== env.DEFENSE_RUNNER_HASH
    )
      throw new ServiceError(403, "Нет доступа к управлению сеансом.");
    const db = env.DB;
    if (!db) throw new ServiceError(503, "База недоступна.");
    const data = command.parse(await readJson(request, 250_000));
    if (data.action === "start") {
      await db.batch([
        db.prepare("DELETE FROM defense_sessions"),
        db
          .prepare(
            "INSERT INTO defense_sessions(id,invite_hash,public_key,expires,seen) VALUES(?,?,?,?,?)",
          )
          .bind(
            data.session,
            data.inviteHash,
            JSON.stringify(data.publicKey),
            Date.now() + sessionLifetime,
            Date.now(),
          ),
      ]);
      return json({ ok: true });
    }
    if (data.action === "stop") {
      await db
        .prepare("DELETE FROM defense_sessions WHERE id=?")
        .bind(data.session)
        .run();
      return json({ ok: true });
    }
    if (data.action === "poll")
      return json({ job: await takeJob(db, data.session) });
    const row = await db
      .prepare(
        `SELECT j.state,j.kind,s.owner FROM defense_jobs j JOIN defense_sessions s ON s.id=j.session_id
      WHERE j.id=? AND s.id=? AND s.expires>? AND j.deadline>?`,
      )
      .bind(data.id, data.session, Date.now(), Date.now())
      .first<{ state: string; kind: string; owner: string }>();
    if (!row) throw new ServiceError(410, "Задание истекло.");
    if (row.state !== "running") return json({ ok: true });
    const response = { ...data.response };
    const writes = [];
    if (row.kind === "grade" && !data.failed) {
      const attempt = response.attempt as Attempt;
      if (!attempt || !attempt.grade || typeof attempt.text !== "string")
        throw new ServiceError(400, "Нет результата проверки.");
      attempt.id = data.id;
      writes.push(attemptStatement(db, row.owner, attempt, true));
      response.persisted = true;
    }
    writes.push(
      db
        .prepare(
          "UPDATE defense_jobs SET state=?, result=? WHERE id=? AND state='running'",
        )
        .bind(
          data.failed ? "failed" : "done",
          JSON.stringify(response),
          data.id,
        ),
    );
    await db.batch(writes);
    return json({ ok: true });
  });
}

import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  activeSession,
  digest,
  enqueue,
  joinSession,
  takeJob,
} from "../lib/defense/session";

function database() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync("drizzle/0002_defense_session.sql", "utf8"));
  function prepare(query: string, params: SQLInputValue[] = []) {
    const stmt = sql.prepare(query);
    return {
      bind: (...values: SQLInputValue[]) => prepare(query, values),
      first: async () => stmt.get(...params) ?? null,
      run: () => ({
        results: stmt.all(...params),
        meta: { changes: sql.prepare("SELECT changes() AS n").get()!.n },
      }),
    };
  }
  const db = {
    prepare,
    batch: async (statements: ReturnType<typeof prepare>[]) => {
      sql.exec("BEGIN");
      try {
        const results = statements.map((s) => s.run());
        sql.exec("COMMIT");
        return results;
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
  } as unknown as D1Database;
  return { db, sql };
}
describe("сеанс защиты", () => {
  it("привязывает приглашение к одному участнику, передаёт зашифрованные части ровно один раз и очищает их", async () => {
    const { db, sql } = database();
    const keys = await crypto.subtle.generateKey(
      {
        name: "RSA-OAEP",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      false,
      ["wrapKey", "unwrapKey"],
    );
    const publicKey = JSON.stringify(
      await crypto.subtle.exportKey("jwk", keys.publicKey),
    );
    sql
      .prepare(
        "INSERT INTO defense_sessions(id,invite_hash,public_key,expires,seen) VALUES(?,?,?,?,?)",
      )
      .run(
        "session",
        await digest("invite"),
        publicKey,
        Date.now() + 300000,
        Date.now(),
      );
    await joinSession(db, "student", "invite");
    await expect(joinSession(db, "another", "invite")).rejects.toThrow();
    expect(await activeSession(db, "another")).toBeNull();
    const active = (await activeSession(db, "student"))!;
    const image = "data:image/jpeg;base64," + "A".repeat(530000);
    const { jobId } = await enqueue(db, active, "transcribe", { image });
    await expect(enqueue(db, active, "grade", {})).rejects.toThrow();
    const job = await takeJob(db, "session");
    expect(job!.id).toBe(jobId);
    expect(job!.parts.length).toBeGreaterThan(1);
    const encrypted = Buffer.concat(
      job!.parts.map((p) => Buffer.from(p, "base64")),
    );
    expect(encrypted.includes(Buffer.from("data:image"))).toBe(false);
    const { iv, key } = JSON.parse(job!.envelope);
    const aes = await crypto.subtle.unwrapKey(
      "raw",
      Buffer.from(key, "base64"),
      keys.privateKey,
      { name: "RSA-OAEP" },
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"],
    );
    const plain = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: Buffer.from(iv, "base64"),
        additionalData: new TextEncoder().encode(jobId),
      },
      aes,
      encrypted,
    );
    expect(JSON.parse(new TextDecoder().decode(plain))).toEqual({ image });
    expect(await takeJob(db, "session")).toBeNull();
    expect(
      sql.prepare("SELECT count(*) AS n FROM defense_parts").get()!.n,
    ).toBe(0);
    sql.prepare("UPDATE defense_jobs SET deadline=0").run();
    sql.prepare("UPDATE defense_sessions SET used=20").run();
    await expect(enqueue(db, active, "grade", {})).rejects.toThrow();
    sql.close();
  });
});

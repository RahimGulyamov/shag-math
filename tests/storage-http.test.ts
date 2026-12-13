import { DatabaseSync } from "node:sqlite";
import { describe, it, expect } from "vitest";
import {
  saveAttempt,
  listAttempts,
  deleteAttempts,
  getProgress,
} from "../lib/storage";
import { readJson, requireOwner, sameOrigin, guarded } from "../lib/http";
import { readFileSync, readdirSync } from "node:fs";
import type { Attempt } from "../lib/types";
const grade = {
  status: "graded" as const,
  score: 2,
  maxScore: 10,
  verdict: "Ответ",
  feedback: "Обоснуйте",
  criteria: [],
  strengths: [],
  improvements: [],
  solutionKind: "answer_only" as const,
};
function makeDb() {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("drizzle")
    .filter((f) => f.endsWith(".sql"))
    .sort())
    sqlite.exec(readFileSync(`drizzle/${file}`, "utf8"));
  const wrap = (sql: string, values: unknown[] = []): unknown => ({
    bind: (...args: unknown[]) => wrap(sql, args),
    run: async () =>
      sqlite.prepare(sql).run(...(values as (string | number)[])),
    all: async () => ({
      results: sqlite.prepare(sql).all(...(values as (string | number)[])),
    }),
  });
  return { sqlite, db: { prepare: wrap } as unknown as D1Database };
}
describe("persistent history ownership with actual SQLite", () => {
  it("retains progress beyond the latest 200 attempts", async () => {
    const { db, sqlite } = makeDb();
    for (let i = 0; i < 201; i++)
      await saveAttempt(db, "alice", {
        id: `a${i}`,
        problemId: i === 0 ? "p01" : "p02",
        text: "work",
        createdAt: new Date(i * 1000).toISOString(),
        grade: { ...grade, score: i === 0 ? 10 : 2 },
        model: "test",
        trace: [],
        usage: { input: 0, output: 0 },
      });
    expect(await listAttempts(db, "alice")).toHaveLength(200);
    expect(await getProgress(db, "alice")).toEqual({
      totalAttempts: 201,
      attemptedIds: ["p01", "p02"],
      solvedIds: ["p01"],
    });
    expect(await getProgress(db, "bob")).toEqual({
      totalAttempts: 0,
      attemptedIds: [],
      solvedIds: [],
    });
    sqlite.close();
  });
  it("stores, reloads and deletes only the current owner's work", async () => {
    const { db, sqlite } = makeDb();
    const attempt: Attempt = {
      id: "one",
      problemId: "p01",
      text: "2/13",
      createdAt: new Date().toISOString(),
      grade,
      model: "test",
      trace: [],
      usage: { input: 0, output: 0 },
    };
    await saveAttempt(db, "alice", attempt);
    await saveAttempt(db, "bob", { ...attempt, id: "two" });
    expect((await listAttempts(db, "alice")).map((a) => a.id)).toEqual(["one"]);
    expect(await listAttempts(db, "unknown")).toEqual([]);
    await deleteAttempts(db, "alice");
    expect(await listAttempts(db, "alice")).toEqual([]);
    expect((await listAttempts(db, "bob")).map((a) => a.id)).toEqual(["two"]);
    sqlite.close();
  });
});
describe("HTTP boundaries", () => {
  it("uses verified request identity, never a body owner", () => {
    expect(() => requireOwner(new Request("https://site.test"))).toThrow();
    expect(
      requireOwner(
        new Request("https://site.test", {
          headers: { "oai-authenticated-user-id": "alice" },
        }),
      ),
    ).toBe("alice");
  });
  it("blocks cross-origin writes", () => {
    expect(() =>
      sameOrigin(
        new Request("https://site.test", {
          headers: { Origin: "https://other.test" },
        }),
      ),
    ).toThrow();
    expect(() =>
      sameOrigin(
        new Request("https://site.test", {
          headers: { Origin: "https://site.test" },
        }),
      ),
    ).not.toThrow();
  });
  it("bounds JSON bodies even without content-length", async () => {
    const req = new Request("https://site.test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: "x".repeat(200) }),
    });
    await expect(readJson(req, 100)).rejects.toThrow("Слишком большой");
  });
  it("returns controlled errors without internal detail", async () => {
    const r = await guarded(async () => {
      throw new Error("private token or SQL");
    });
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain("private");
  });
});

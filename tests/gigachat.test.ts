import { describe, it, expect, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import {
  createGigaChatClient,
  normalizeAuthorizationKey,
} from "../lib/grading/gigachat";
import { gigaChatConfig, providerConfig } from "../lib/grading/provider";
import {
  sealCredential,
  openCredential,
  connectGigaChat,
  runtimeConfig,
} from "../lib/grading/credentials";
import { gradeSubmission } from "../lib/grading/agent";
import { transcribe } from "../lib/grading/transcription";

const key = btoa("test-client:test-secret");
const master = btoa("a".repeat(32));
const env = {
  LLM_PROVIDER: "gigachat",
  GIGACHAT_FREEMIUM_CONFIRMED: "true",
  GIGACHAT_CREDENTIAL_ENCRYPTION_KEY: master,
};
const config = gigaChatConfig(env, key);
const token = () =>
  Response.json({
    access_token: "test-access-token",
    expires_at: Date.now() + 1800000,
  });
const response = (content: unknown) =>
  Response.json({
    choices: [
      {
        message: { role: "assistant", content: JSON.stringify(content) },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 10, completion_tokens: 20 },
  });
function makeDb() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("drizzle")
    .filter((n) => n.endsWith(".sql"))
    .sort())
    sqlite.exec(readFileSync(`drizzle/${name}`, "utf8"));
  const wrap = (sql: string, values: unknown[] = []): unknown => ({
    bind: (...args: unknown[]) => wrap(sql, args),
    first: async () => sqlite.prepare(sql).get(...(values as string[])) ?? null,
    run: async () => sqlite.prepare(sql).run(...(values as string[])),
  });
  return { sqlite, db: { prepare: wrap } as unknown as D1Database };
}

describe("GigaChat protocol (mocked external requests)", () => {
  it("stops at OAuth redirects without forwarding credentials", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.redirect("https://unexpected.invalid/", 307),
      );
    await expect(
      createGigaChatClient(config, fetcher).checkConnection(),
    ).rejects.toThrow("перенаправление");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][1]?.redirect).toBe("manual");
  });
  it("uses only PERS OAuth, official hosts, request-local token reuse and real MCP function results", async () => {
    const text = "Байес. Полная вероятность 0.0585. Ответ 2/13.";
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        Response.json({
          choices: [
            {
              message: {
                role: "assistant",
                content: "",
                functions_state_id: "state1",
                function_call: {
                  name: "check_numeric_answer",
                  arguments: { problem_id: "p01", answer: "2/13" },
                },
              },
              finish_reason: "function_call",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        response({
          status: "graded",
          solutionKind: "reasoned",
          verdict: "Верно",
          feedback: "Верно",
          strengths: [],
          improvements: [],
          criteria: [
            { id: "approach", points: 3, evidence: "S1", feedback: "Метод" },
            {
              id: "reasoning",
              points: 5,
              evidence: "S2",
              feedback: "Расчёт",
            },
            { id: "answer", points: 2, evidence: "S3", feedback: "Ответ" },
          ],
        }),
      );
    const result = await gradeSubmission("p01", text, config, fetcher);
    expect(result.grade.score).toBe(10);
    expect(result.trace.map((t) => t.name)).toEqual([
      "get_grading_context",
      "check_numeric_answer",
    ]);
    expect(fetcher).toHaveBeenCalledTimes(3);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://ngw.devices.sberbank.ru:9443/api/v2/oauth");
    expect(init?.body).toBe("scope=GIGACHAT_API_PERS");
    expect(new Headers(init?.headers).get("RqUID")).toMatch(/^[0-9a-f-]{36}$/);
    for (const call of fetcher.mock.calls)
      expect(call[1]?.redirect).toBe("manual");
    const body = JSON.parse(fetcher.mock.calls[2][1]!.body as string);
    expect(
      body.messages.filter((m: { role: string }) => m.role === "system"),
    ).toHaveLength(1);
    expect(body.messages.at(-1)).toMatchObject({
      role: "function",
      name: "check_numeric_answer",
    });
    expect(JSON.parse(body.messages.at(-1).content).matches).toBe(true);
    expect(body.messages.at(-2).functions_state_id).toBe("state1");
    expect(body.response_format).toMatchObject({
      type: "json_schema",
      strict: true,
    });
    const student = JSON.parse(
      body.messages.find((m: { role: string }) => m.role === "user").content,
    );
    expect(
      student.student_solution.map((s: { text: string }) => s.text),
    ).toEqual(result.grade.criteria.map((c) => c.evidence));
    expect(
      body.response_format.schema.properties.criteria.items.properties.evidence
        .anyOf,
    ).toContainEqual({ type: "string", enum: ["S1", "S2", "S3"] });
    expect(body.tools).toBeUndefined();
  });
  it("uploads photographs once, transcribes them separately and deletes temporary files", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(Response.json({ id: "file-test" }))
      .mockResolvedValueOnce(
        response({ readable: true, text: "x = 2", warnings: [] }),
      )
      .mockResolvedValueOnce(Response.json({ deleted: true }));
    const result = await transcribe(
      "data:image/png;base64,iVBORw0KGgo=",
      config,
      fetcher,
    );
    expect(result.text).toBe("x = 2");
    expect(result).not.toHaveProperty("score");
    const form = fetcher.mock.calls[1][1]!.body as FormData;
    expect(form.get("purpose")).toBe("general");
    const body = JSON.parse(fetcher.mock.calls[2][1]!.body as string);
    expect(body.messages.at(-1).attachments).toEqual(["file-test"]);
    expect(JSON.stringify(body)).not.toContain("base64");
    expect(fetcher.mock.calls[3][0]).toBe(
      "https://api.giga.chat/v1/files/file-test/delete",
    );
  });
  it("attempts file cleanup after generation failure and reports cleanup failures", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(Response.json({ id: "file-test" }))
      .mockResolvedValueOnce(new Response("private", { status: 500 }))
      .mockResolvedValueOnce(Response.json({ deleted: true }));
    await expect(
      transcribe("data:image/png;base64,iVBORw0KGgo=", config, fetcher),
    ).rejects.toThrow("отклонил запрос");
    expect(fetcher.mock.calls.at(-1)?.[0]).toContain("/file-test/delete");
    const failedCleanup = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(Response.json({ id: "file-test" }))
      .mockResolvedValueOnce(
        response({ readable: true, text: "2", warnings: [] }),
      )
      .mockResolvedValueOnce(new Response("private", { status: 500 }));
    expect(
      (
        await transcribe(
          "data:image/png;base64,iVBORw0KGgo=",
          config,
          failedCleanup,
        )
      ).warnings.join(),
    ).toContain("удаление");
  });
  it("stops on quota errors, sanitizes provider errors and never falls back", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        new Response("secret-provider-body", { status: 429 }),
      );
    await expect(
      createGigaChatClient(config, fetcher).complete({ messages: [] }),
    ).rejects.toThrow("бесплатная квота");
    expect(fetcher).toHaveBeenCalledTimes(2);
    const denied = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(key, { status: 401 }));
    await expect(
      createGigaChatClient(config, denied).checkConnection(),
    ).rejects.toThrow("не принял ключ");
  });
  it("rejects unknown models and requires explicit Freemium configuration without OpenAI fallback", () => {
    expect(() => gigaChatConfig({}, key)).toThrow("Freemium");
    expect(() =>
      gigaChatConfig({ ...env, LLM_MODEL: "unexpected" }, key),
    ).toThrow("Модель");
    expect(
      providerConfig({
        ...env,
        LLM_API_KEY: "other-provider-key",
        LLM_MODEL: "other",
      }),
    ).toBeNull();
    expect(() => normalizeAuthorizationKey("test-access-token")).toThrow();
  });
});
describe("encrypted account-owned credentials", () => {
  it("uses fresh authenticated ciphertext and rejects another owner, key or tampering", async () => {
    const a = await sealCredential(key, "alice", master),
      b = await sealCredential(key, "alice", master);
    expect(a).not.toBe(b);
    expect(a).not.toContain(key);
    expect(a).not.toContain("test-secret");
    expect(await openCredential(a, "alice", master)).toBe(key);
    await expect(openCredential(a, "bob", master)).rejects.toThrow("прочитать");
    await expect(
      openCredential(a, "alice", btoa("b".repeat(32))),
    ).rejects.toThrow("прочитать");
    const corrupt = JSON.parse(a);
    corrupt.data = "AAAA";
    await expect(
      openCredential(JSON.stringify(corrupt), "alice", master),
    ).rejects.toThrow("прочитать");
  });
  it("verifies without generation, stores ciphertext only and isolates lookup by owner", async () => {
    const { sqlite, db } = makeDb();
    try {
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(token())
        .mockResolvedValueOnce(
          Response.json({ data: [{ id: "GigaChat-2-Max" }] }),
        );
      expect(
        await connectGigaChat({ ...env, DB: db }, "alice", key, fetcher),
      ).toEqual({ connected: true });
      expect(fetcher.mock.calls.map((c) => c[0])).toEqual([
        "https://ngw.devices.sberbank.ru:9443/api/v2/oauth",
        "https://api.giga.chat/v1/models",
      ]);
      const stored = sqlite
        .prepare("SELECT * FROM provider_credentials")
        .get()!;
      expect(JSON.stringify(stored)).not.toContain(key);
      expect((await runtimeConfig({ ...env, DB: db }, "alice"))?.apiKey).toBe(
        key,
      );
      expect(await runtimeConfig({ ...env, DB: db }, "bob")).toBeNull();
      expect(await runtimeConfig({ ...env, DB: db })).toBeNull();
      const denied = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response("private", { status: 401 }));
      await expect(
        connectGigaChat(
          { ...env, DB: db },
          "alice",
          btoa("new:invalid"),
          denied,
        ),
      ).rejects.toThrow();
      expect((await runtimeConfig({ ...env, DB: db }, "alice"))?.apiKey).toBe(
        key,
      );
    } finally {
      sqlite.close();
    }
  });
});

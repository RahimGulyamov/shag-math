import { describe, it, expect, vi } from "vitest";
import { findProblem } from "../content/problems";
import { evidenceExcerpts, validateGrade } from "../lib/grading/validation";
import { gradeSubmission } from "../lib/grading/agent";
import { complete, providerConfig } from "../lib/grading/provider";
import { validateImage, transcribe } from "../lib/grading/transcription";
const config = {
  apiKey: "test-only-not-a-key",
  model: "mock-model",
  baseUrl: "https://provider.invalid/v1",
  visionModel: "mock-vision",
};
const text = "Байес. Полная вероятность 0.0585. Ответ 2/13.";
const valid = () => ({
  status: "graded",
  solutionKind: "reasoned",
  verdict: "Верно",
  feedback: "Модель и расчёт верны.",
  strengths: ["Правильно применена формула"],
  improvements: [],
  criteria: [
    { id: "approach", points: 3, evidence: "Байес", feedback: "Метод выбран" },
    {
      id: "reasoning",
      points: 5,
      evidence: "Полная вероятность 0.0585",
      feedback: "Расчёт обоснован",
    },
    { id: "answer", points: 2, evidence: "2/13", feedback: "Верный ответ" },
  ],
});
const response = (content: unknown, extra: Record<string, unknown> = {}) =>
  Response.json({
    choices: [
      {
        message: {
          role: "assistant",
          content:
            typeof content === "string" ? content : JSON.stringify(content),
        },
        finish_reason: "stop",
        ...extra,
      },
    ],
    usage: { prompt_tokens: 100, completion_tokens: 50 },
  });
describe("score integrity", () => {
  it("resolves source IDs to verbatim evidence and rejects missing or foreign evidence", () => {
    const excerpts = evidenceExcerpts(text);
    const raw = valid();
    raw.criteria.forEach((criterion, i) => {
      criterion.evidence = `S${i + 1}`;
    });
    const grade = validateGrade(raw, findProblem("p01"), text, excerpts);
    expect(grade.criteria.map((c) => c.evidence)).toEqual([
      "Байес.",
      "Полная вероятность 0.0585.",
      "Ответ 2/13.",
    ]);
    raw.criteria[0].evidence = "S99";
    expect(() =>
      validateGrade(raw, findProblem("p01"), text, excerpts),
    ).toThrow();
    raw.criteria[0].evidence = "S1";
    expect(() =>
      validateGrade(raw, findProblem("p01"), text, [
        "Чужая цитата",
        ...excerpts.slice(1),
      ]),
    ).toThrow();
  });
  it("computes total on the server", () =>
    expect(validateGrade(valid(), findProblem("p01"), text).score).toBe(10));
  it("caps answer-only work without granting method points", () => {
    const raw = valid();
    raw.solutionKind = "answer_only";
    expect(validateGrade(raw, findProblem("p01"), text).score).toBe(2);
  });
  it.each([
    "duplicate",
    "missing",
    "overflow",
    "evidence",
    "fraction",
    "score",
  ])("rejects invalid grading: %s", (kind) => {
    const raw = valid();
    if (kind === "duplicate") raw.criteria[1].id = "approach";
    if (kind === "missing") raw.criteria.pop();
    if (kind === "overflow") raw.criteria[0].points = 4;
    if (kind === "evidence")
      raw.criteria[1].evidence = "Слова, которых нет в работе";
    if (kind === "fraction") raw.criteria[0].points = 1.3;
    if (kind === "score") Object.assign(raw, { score: 10 });
    expect(() => validateGrade(raw, findProblem("p01"), text)).toThrow();
  });
  it("leaves uncertain work unscored", () => {
    expect(
      validateGrade(
        { ...valid(), status: "needs_review", criteria: [] },
        findProblem("p01"),
        text,
      ),
    ).toMatchObject({ score: null, criteria: [] });
  });
});
describe("real MCP-backed agent with mocked provider", () => {
  it("uses MCP evidence and a bounded function-call loop", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        response(null, {
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call1",
                type: "function",
                function: {
                  name: "check_numeric_answer",
                  arguments: JSON.stringify({
                    problem_id: "p01",
                    answer: "2/13",
                  }),
                },
              },
            ],
          },
          finish_reason: "tool_calls",
        }),
      )
      .mockResolvedValueOnce(response(valid()));
    const result = await gradeSubmission("p01", text, config, fetcher);
    expect(result.grade.score).toBe(10);
    expect(result.trace.map((t) => t.name)).toEqual([
      "get_grading_context",
      "check_numeric_answer",
    ]);
    expect(result.usage).toEqual({ input: 200, output: 100 });
    const body = JSON.parse(fetcher.mock.calls[1][1]!.body as string);
    expect(body.messages.at(-1).role).toBe("tool");
    expect(JSON.parse(body.messages.at(-1).content).matches).toBe(true);
  });
  it("rejects truncated or malformed grades", async () => {
    await expect(
      gradeSubmission("p01", text, config, async () =>
        response("{", { finish_reason: "length" }),
      ),
    ).rejects.toThrow("не завершён");
    await expect(
      gradeSubmission("p01", text, config, async () =>
        response({ ...valid(), score: 100 }),
      ),
    ).rejects.toThrow("не прошёл");
  });
  it("does not execute a model request to access another task", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        response(null, {
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "c",
                type: "function",
                function: {
                  name: "get_grading_context",
                  arguments: '{"problem_id":"p02"}',
                },
              },
            ],
          },
          finish_reason: "tool_calls",
        }),
      )
      .mockResolvedValueOnce(response(valid()));
    await gradeSubmission("p01", text, config, fetcher);
    const body = JSON.parse(fetcher.mock.calls[1][1]!.body as string);
    expect(JSON.parse(body.messages.at(-1).content)).toHaveProperty("error");
  });
});
describe("provider and images", () => {
  it("has no implicit live provider without both key and model", () => {
    expect(providerConfig({})).toBeNull();
    expect(providerConfig({ LLM_API_KEY: "x" })).toBeNull();
    expect(() =>
      providerConfig({
        LLM_API_KEY: "x",
        LLM_MODEL: "m",
        LLM_BASE_URL: "http://bad.test",
      }),
    ).toThrow();
  });
  it("redacts provider error bodies", async () => {
    await expect(
      complete(
        config,
        {},
        async () => new Response("secret-body", { status: 401 }),
      ),
    ).rejects.toThrow("Провайдер отклонил");
  });
  it.each([
    "https://evil.invalid/img.png",
    "data:image/svg+xml;base64,PHN2Zz4=",
    "data:image/png;base64,YmFk",
  ])("rejects bad image %s", (value) =>
    expect(() => validateImage(value)).toThrow(),
  );
  it("separates transcription from grading and preserves low readability", async () => {
    const image = "data:image/png;base64,iVBORw0KGgo=";
    const out = await transcribe(image, config, async () =>
      response({
        readable: false,
        text: "[неразборчиво]",
        warnings: ["Размыто"],
      }),
    );
    expect(out.readable).toBe(false);
    expect(out).not.toHaveProperty("score");
  });
  it("accepts one complete fenced transcript and rejects extra commentary or an empty readable result", async () => {
    const image = "data:image/png;base64,iVBORw0KGgo=";
    const content = JSON.stringify({
      readable: true,
      text: "a / b",
      warnings: [],
    });
    const fenced = "\x60\x60\x60json\n" + content + "\n\x60\x60\x60";
    expect(
      (await transcribe(image, config, async () => response(fenced))).text,
    ).toBe("a / b");
    await expect(
      transcribe(image, config, async () => response(fenced + "\nextra")),
    ).rejects.toThrow();
    await expect(
      transcribe(image, config, async () =>
        response({ readable: true, text: "", warnings: [] }),
      ),
    ).rejects.toThrow();
  });
});

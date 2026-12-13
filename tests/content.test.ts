import { describe, it, expect } from "vitest";
import katex from "katex";
import { problems, publicProblem, findProblem } from "../content/problems";
import { parseNumeric, checkNumeric } from "../lib/math/numeric";
describe("editorial content", () => {
  it("has 24 unique tasks and balanced topics", () => {
    expect(problems).toHaveLength(24);
    expect(new Set(problems.map((p) => p.id)).size).toBe(24);
    for (const topic of ["probability", "statistics", "linear"])
      expect(problems.filter((p) => p.topic === topic)).toHaveLength(8);
    for (const p of problems) {
      expect(p.criteria.reduce((s, c) => s + c.max, 0)).toBe(p.maxScore);
      expect(p.solution.length).toBeGreaterThan(80);
      expect(new Set(p.criteria.map((c) => c.id)).size).toBe(p.criteria.length);
    }
  });
  it("does not expose answer keys or reference methods in public serialization", () => {
    for (const p of problems) {
      const pub = publicProblem(p);
      for (const key of ["solution", "answer", "numericAnswer", "criteria"])
        expect(pub).not.toHaveProperty(key);
    }
  });
  it("renders all authored LaTeX without parse errors", () => {
    for (const p of problems)
      for (const text of [
        p.statement,
        p.question,
        p.hint,
        p.answer,
        p.solution,
      ])
        for (const match of text.matchAll(/\$([^$]+)\$/g))
          expect(() =>
            katex.renderToString(match[1], { throwOnError: true }),
          ).not.toThrow();
  });
  it("checks key numerical references independently", () => {
    expect(findProblem("p01").numericAnswer).toBeCloseTo(90 / (90 + 495));
    expect(findProblem("p07").numericAnswer).toBeCloseTo(
      10 * (1 - (9 / 10) ** 5),
    );
    expect(findProblem("p06").numericAnswer).toBeCloseTo(1 - 1 / 3);
    expect(findProblem("s05").numericAnswer).toBeCloseTo(1 - (1 - 0.05) ** 20);
  });
});
describe("bounded numeric verifier", () => {
  it.each([
    ["2/13", 2 / 13],
    ["0,125", 0.125],
    ["1e-3", 0.001],
    ["-1 / 4", -0.25],
  ])("parses %s", (s, n) => expect(parseNumeric(s)).toBe(n));
  it.each([
    "1/0",
    "Infinity",
    "NaN",
    "2**3",
    "process.exit()",
    "1;2",
    "9e9999",
    "15%",
    "2/3/4",
  ])("rejects %s", (s) => expect(parseNumeric(s)).toBeNull());
  it("separates unsupported tasks, invalid input and numeric agreement", () => {
    expect(checkNumeric(undefined, "1").supported).toBe(false);
    expect(checkNumeric(1, "word")).toHaveProperty("parsed", false);
    expect(checkNumeric(2 / 13, "0.1538")).toHaveProperty("matches", true);
    expect(checkNumeric(2 / 13, "0.9")).toHaveProperty("matches", false);
  });
});

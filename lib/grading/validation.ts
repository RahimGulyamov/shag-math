import { z } from "zod";
import type { Grade, PrivateProblem } from "../types";

export const modelGradeSchema = z
  .object({
    status: z.enum(["graded", "needs_review"]),
    solutionKind: z.enum(["answer_only", "reasoned"]),
    verdict: z.string().min(1).max(300),
    feedback: z.string().min(1).max(4000),
    strengths: z.array(z.string().max(500)).max(5),
    improvements: z.array(z.string().max(500)).max(5),
    criteria: z
      .array(
        z.object({
          id: z.string().max(50),
          points: z.number().finite().min(0).multipleOf(0.5),
          feedback: z.string().min(1).max(1000),
          evidence: z.string().min(1).max(2000).nullable(),
        }),
      )
      .max(10),
  })
  .strict();
const normalized = (s: string) => s.replace(/\s+/g, " ").trim();

// Keep each selectable excerpt verbatim, including decimal points and LaTeX.
export function evidenceExcerpts(text: string): string[] {
  const excerpts: string[] = [];
  for (let part of text.split(/(?<=[.!?;])\s+|\n+/u)) {
    part = part.trim();
    while (part.length) {
      let end = Math.min(240, part.length);
      if (end < part.length) {
        const space = part.lastIndexOf(" ", end);
        if (space > 0) end = space;
      }
      excerpts.push(part.slice(0, end));
      if (excerpts.length > 96) return [];
      part = part.slice(end).trimStart();
    }
  }
  return excerpts;
}

export function validateGrade(
  raw: unknown,
  problem: PrivateProblem,
  text: string,
  excerpts: string[] = [],
): Grade {
  const parsed = modelGradeSchema.parse(raw);
  if (parsed.status === "needs_review") {
    return { ...parsed, criteria: [], score: null, maxScore: problem.maxScore };
  }
  if (parsed.criteria.length !== problem.criteria.length)
    throw new Error("Неполные критерии оценивания");
  const seen = new Set<string>();
  const criteria = parsed.criteria.map((c) => {
    const rubric = problem.criteria.find((r) => r.id === c.id);
    if (!rubric || seen.has(c.id) || c.points > rubric.max)
      throw new Error("Недопустимое начисление баллов");
    seen.add(c.id);
    const reference = excerpts.length && c.evidence?.match(/^S([1-9]\d*)$/);
    if (reference) {
      const excerpt = excerpts[Number(reference[1]) - 1];
      if (!excerpt)
        throw new Error("Начисленные баллы не подтверждены фрагментом работы");
      c = { ...c, evidence: excerpt };
    }
    if (
      c.points > 0 &&
      (!c.evidence || !normalized(text).includes(normalized(c.evidence)))
    ) {
      throw new Error("Начисленные баллы не подтверждены фрагментом работы");
    }
    // Answer-only work cannot earn points for method or reasoning.
    const points =
      parsed.solutionKind === "answer_only" && c.id !== "answer" ? 0 : c.points;
    return { ...c, points, title: rubric.title, max: rubric.max };
  });
  const total = criteria.reduce((s, c) => s + c.points, 0);
  const score =
    parsed.solutionKind === "answer_only"
      ? Math.min(total, problem.answerOnlyMax)
      : total;
  return { ...parsed, criteria, score, maxScore: problem.maxScore };
}

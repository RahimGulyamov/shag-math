import type { Attempt, Progress } from "./types";
type Row = {
  id: string;
  problem_id: string;
  submission_text: string;
  grade_json: string;
  model: string;
  trace_json: string;
  usage_json: string;
  created_at: string;
};
export function attemptStatement(
  db: D1Database,
  owner: string,
  attempt: Attempt,
  idempotent = false,
) {
  return db
    .prepare(
      "INSERT INTO attempts (id,owner,problem_id,submission_text,grade_json,model,trace_json,usage_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)" +
        (idempotent ? " ON CONFLICT(id) DO NOTHING" : ""),
    )
    .bind(
      attempt.id,
      owner,
      attempt.problemId,
      attempt.text,
      JSON.stringify(attempt.grade),
      attempt.model,
      JSON.stringify(attempt.trace),
      JSON.stringify(attempt.usage),
      attempt.createdAt,
    );
}
export async function saveAttempt(
  db: D1Database,
  owner: string,
  attempt: Attempt,
) {
  await attemptStatement(db, owner, attempt).run();
}
export async function listAttempts(
  db: D1Database,
  owner: string,
): Promise<Attempt[]> {
  const { results } = await db
    .prepare(
      "SELECT id,problem_id,submission_text,grade_json,model,trace_json,usage_json,created_at FROM attempts WHERE owner = ? ORDER BY created_at DESC LIMIT 200",
    )
    .bind(owner)
    .all<Row>();
  return results.map((row) => ({
    id: row.id,
    problemId: row.problem_id,
    text: row.submission_text,
    grade: JSON.parse(row.grade_json),
    model: row.model,
    trace: JSON.parse(row.trace_json),
    usage: JSON.parse(row.usage_json),
    createdAt: row.created_at,
  }));
}
export async function deleteAttempts(db: D1Database, owner: string) {
  await db.prepare("DELETE FROM attempts WHERE owner = ?").bind(owner).run();
}
export async function getProgress(
  db: D1Database,
  owner: string,
): Promise<Progress> {
  const { results } = await db
    .prepare(
      "SELECT problem_id, COUNT(*) AS total, MAX(CASE WHEN json_extract(grade_json, '$.status') = 'graded' AND json_extract(grade_json, '$.score') = json_extract(grade_json, '$.maxScore') THEN 1 ELSE 0 END) AS solved FROM attempts WHERE owner = ? GROUP BY problem_id",
    )
    .bind(owner)
    .all<{ problem_id: string; total: number; solved: number }>();
  return {
    totalAttempts: results.reduce((s, r) => s + r.total, 0),
    attemptedIds: results.map((r) => r.problem_id),
    solvedIds: results.filter((r) => r.solved === 1).map((r) => r.problem_id),
  };
}

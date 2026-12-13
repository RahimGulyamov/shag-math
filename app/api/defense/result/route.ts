import { env } from "cloudflare:workers";
import { guarded, json, requireOwner } from "../../../../lib/http";
import { ServiceError } from "../../../../lib/grading/protocol";

export async function GET(request: Request) {
  return guarded(async () => {
    const owner = requireOwner(request);
    const id = new URL(request.url).searchParams.get("id") ?? "";
    const row = await env.DB?.prepare(
      `SELECT j.state,j.result FROM defense_jobs j
      JOIN defense_sessions s ON s.id=j.session_id WHERE j.id=? AND s.owner=? AND j.deadline>?`,
    )
      .bind(id, owner, Date.now())
      .first<{ state: string; result: string | null }>();
    if (!row)
      throw new ServiceError(
        410,
        "Задание недоступно или время проверки истекло.",
      );
    if (!row.result) return json({ pending: true }, 202);
    return json(JSON.parse(row.result), row.state === "failed" ? 502 : 200);
  });
}

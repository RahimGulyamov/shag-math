import { env } from "cloudflare:workers";
import { activeSession, enqueue } from "../../../lib/defense/session";
import { z } from "zod";
import { findProblem } from "../../../content/problems";
import { gradeSubmission } from "../../../lib/grading/agent";
import { ServiceError } from "../../../lib/grading/provider";
import { runtimeConfig } from "../../../lib/grading/credentials";
import {
  json,
  guarded,
  requireOwner,
  sameOrigin,
  readJson,
} from "../../../lib/http";
import { saveAttempt } from "../../../lib/storage";
export const inputSchema = z
  .object({
    problemId: z.string().regex(/^[psl]0[1-8]$/),
    text: z.string().trim().min(1).max(16000),
  })
  .strict();
export async function POST(request: Request) {
  return guarded(async () => {
    sameOrigin(request);
    const owner = requireOwner(request);
    const input = inputSchema.parse(await readJson(request));
    findProblem(input.problemId);
    const defense =
      env.DEFENSE_RUNNER_HASH && env.DB
        ? await activeSession(env.DB, owner)
        : null;
    if (defense && env.DB) {
      return json(await enqueue(env.DB, defense, "grade", input), 202);
    }
    const config = await runtimeConfig(
      env as unknown as Record<string, unknown> & { DB?: D1Database },
      owner,
    );
    if (!config)
      throw new ServiceError(
        503,
        "AI-проверка пока не подключена. Решение останется в черновике на этом устройстве.",
      );
    if (!env.DB)
      throw new ServiceError(
        503,
        "Хранилище попыток недоступно. Проверка не запущена.",
      );
    const result = await gradeSubmission(input.problemId, input.text, config);
    const attempt = {
      ...result,
      id: crypto.randomUUID(),
      problemId: input.problemId,
      text: input.text,
      createdAt: new Date().toISOString(),
    };
    const url = new URL(request.url);
    if (url.hostname === "127.0.0.1" && url.searchParams.get("save") === "no")
      return json({ attempt, persisted: false });
    try {
      await saveAttempt(env.DB, owner, attempt);
    } catch {
      return json({
        attempt,
        persisted: false,
        warning:
          "Оценка получена, но сохранить историю не удалось. Скачайте результат; повторная отправка снова вызовет модель.",
      });
    }
    return json({ attempt, persisted: true });
  });
}

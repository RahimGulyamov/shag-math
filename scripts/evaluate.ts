import { evaluationCases } from "../content/evaluation";
import { gradeSubmission } from "../lib/grading/agent";
import { providerConfig } from "../lib/grading/provider";
import { mkdir, writeFile } from "node:fs/promises";
if (!process.argv.includes("--live")) {
  console.log(
    JSON.stringify(
      {
        mode: "inventory",
        cases: evaluationCases.length,
        note: "Подготовленные авторские примеры. Реальная модель не вызывалась. Для платного прогона явно передайте --live и серверные переменные окружения.",
      },
      null,
      2,
    ),
  );
} else {
  const config = providerConfig(process.env);
  if (!config)
    throw new Error(
      "Задайте LLM_API_KEY и LLM_MODEL в окружении процесса; не передавайте ключ аргументом команды.",
    );
  const rows = [];
  for (const test of evaluationCases) {
    const start = Date.now();
    try {
      const result = await gradeSubmission(test.problemId, test.text, config);
      rows.push({
        caseId: test.id,
        expectedRange: [test.min, test.max],
        actual: result.grade.score,
        inRange:
          result.grade.score !== null &&
          result.grade.score >= test.min &&
          result.grade.score <= test.max,
        durationMs: Date.now() - start,
        ...result,
      });
    } catch (error) {
      rows.push({
        caseId: test.id,
        error: (error as Error).message,
        durationMs: Date.now() - start,
      });
    }
  }
  await mkdir("outputs", { recursive: true });
  await writeFile(
    "outputs/evaluation.json",
    JSON.stringify(
      {
        model: config.model,
        createdAt: new Date().toISOString(),
        annotation: "Авторские ориентиры; независимая разметка ещё нужна",
        rows,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      completed: rows.length,
      inRange: rows.filter((r) => "inRange" in r && r.inRange).length,
      file: "outputs/evaluation.json",
    }),
  );
}

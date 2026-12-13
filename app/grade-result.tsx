import type { Grade, Trace } from "../lib/types";
import { MathText } from "./math-text";
import { Check, ArrowUpRight, CircleHelp } from "lucide-react";
export function GradeResult({
  grade,
  trace = [],
  example = false,
}: {
  grade: Grade;
  trace?: Trace[];
  example?: boolean;
}) {
  return (
    <section
      className="result-card"
      aria-label={example ? "Пример проверки" : "Результат проверки"}
      aria-live="polite"
    >
      <div className="result-top">
        <div>
          <span className="eyebrow">
            {example
              ? "ПОДГОТОВЛЕННЫЙ ПРИМЕР · НЕ AI-ПРОГОН"
              : "ПРЕДВАРИТЕЛЬНАЯ AI-ОЦЕНКА"}
          </span>
          <h2>
            {grade.verdict.trim().toLowerCase() === "correct"
              ? "Решение верное"
              : grade.verdict}
          </h2>
        </div>
        <div className="score">
          {grade.score ?? <CircleHelp size={28} />}
          <small>
            {grade.score !== null ? ` / ${grade.maxScore}` : "без балла"}
          </small>
        </div>
      </div>
      <p className="feedback">
        <MathText text={grade.feedback} />
      </p>
      {grade.criteria.map((c) => (
        <div className="criterion" key={c.id}>
          <div className="criterion-heading">
            <strong>{c.title}</strong>
            <span>
              {c.points} / {c.max}
            </span>
          </div>
          <div className="criterion-bar">
            <i style={{ width: `${(c.points / c.max) * 100}%` }} />
          </div>
          <p>
            <MathText text={c.feedback} />
          </p>
          {c.evidence && <blockquote>{c.evidence}</blockquote>}
        </div>
      ))}
      {!!grade.strengths.length && (
        <div className="result-list">
          <h3>
            <Check size={16} />
            Что получилось
          </h3>
          {grade.strengths.map((s) => (
            <p key={s}>
              <MathText text={s} />
            </p>
          ))}
        </div>
      )}
      {!!grade.improvements.length && (
        <div className="result-list">
          <h3>
            <ArrowUpRight size={17} />
            Следующий шаг
          </h3>
          {grade.improvements.map((s) => (
            <p key={s}>
              <MathText text={s} />
            </p>
          ))}
        </div>
      )}
      {!!trace.length && (
        <details className="technical">
          <summary>Инструменты проверки · MCP</summary>
          {trace.map((t, i) => (
            <div key={i}>
              <code>{t.name}</code>
              <span>
                {t.ok ? "выполнен" : "ошибка"} · {t.durationMs} мс
              </span>
            </div>
          ))}
          <p>Критерии получены через MCP. Число баллов рассчитано сервером.</p>
        </details>
      )}
      <p className="fine-print">
        Это учебная оценка: AI может ошибаться. Спорное решение стоит обсудить с
        преподавателем или коллегой.
      </p>
    </section>
  );
}
export const exampleGrade: Grade = {
  status: "graded",
  score: 2,
  maxScore: 10,
  solutionKind: "answer_only",
  verdict: "Ответ верный. Добавим обоснование?",
  feedback:
    "В этом примере отправлено только «Ответ: 2/13». Правильное число приносит 2 балла. Для остальных баллов нужно показать, откуда берутся числитель и знаменатель формулы Байеса.",
  criteria: [
    {
      id: "approach",
      title: "Математическая модель",
      max: 3,
      points: 0,
      evidence: null,
      feedback: "Формула Байеса или эквивалентное рассуждение не приведены.",
    },
    {
      id: "reasoning",
      title: "Ход рассуждений",
      max: 5,
      points: 0,
      evidence: null,
      feedback: "Нет расчёта истинных и ложных положительных результатов.",
    },
    {
      id: "answer",
      title: "Ответ и вывод",
      max: 2,
      points: 2,
      evidence: "2/13",
      feedback: "Числовой ответ совпадает с правильным.",
    },
  ],
  strengths: ["Получен верный числовой ответ."],
  improvements: [
    "Обозначьте события и найдите полную вероятность положительного теста.",
    "Покажите подстановку в формулу Байеса, затем объясните результат.",
  ],
};

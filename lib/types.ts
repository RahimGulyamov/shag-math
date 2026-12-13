export type Topic = "probability" | "statistics" | "linear";
export type Difficulty = "easy" | "medium" | "hard";
export type Problem = {
  id: string;
  title: string;
  topic: Topic;
  difficulty: Difficulty;
  minutes: number;
  tags: string[];
  statement: string;
  question: string;
  hint: string;
  maxScore: number;
  answerOnlyMax: number;
  prerequisites: string[];
};
export type Criterion = {
  id: string;
  title: string;
  max: number;
  description: string;
};
export type PrivateProblem = Problem & {
  solution: string;
  answer: string;
  numericAnswer?: number;
  criteria: Criterion[];
};
export type CriterionGrade = {
  id: string;
  points: number;
  feedback: string;
  evidence: string | null;
};
export type Grade = {
  status: "graded" | "needs_review";
  score: number | null;
  maxScore: number;
  verdict: string;
  feedback: string;
  criteria: (CriterionGrade & { title: string; max: number })[];
  strengths: string[];
  improvements: string[];
  solutionKind: "answer_only" | "reasoned";
};
export type Trace = { name: string; durationMs: number; ok: boolean };
export type Attempt = {
  id: string;
  problemId: string;
  text: string;
  createdAt: string;
  grade: Grade;
  model: string;
  trace: Trace[];
  usage: { input: number; output: number };
};
export type Progress = {
  totalAttempts: number;
  attemptedIds: string[];
  solvedIds: string[];
};
export const topics: Record<Topic, string> = {
  probability: "Теория вероятностей",
  statistics: "Математическая статистика",
  linear: "Линейная алгебра",
};
export const difficulties: Record<Difficulty, string> = {
  easy: "Базовая",
  medium: "Средняя",
  hard: "Сложная",
};

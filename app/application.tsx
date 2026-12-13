"use client";
import { useEffect, useMemo, useState, useRef } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Search,
  SlidersHorizontal,
  Route,
  History,
  Lightbulb,
  Settings,
  Upload,
  FileText,
  X,
  LoaderCircle,
  ShieldCheck,
  ExternalLink,
  Download,
  Trash2,
  Sparkles,
  Menu,
} from "lucide-react";
import {
  topics,
  difficulties,
  type Topic,
  type Problem,
  type Attempt,
  type Progress,
} from "../lib/types";
import { MathText } from "./math-text";
import { GradeResult, exampleGrade } from "./grade-result";

type View =
  | "catalogue"
  | "practice"
  | "history"
  | "paths"
  | "method"
  | "settings";
type Status = {
  defense: boolean;
  defenseAvailable: boolean;
  configured: boolean;
  visionConfigured: boolean;
  signedIn: boolean;
  storage: boolean;
  model: string | null;
  provider: string;
  setupAvailable: boolean;
};
const navigation = [
  { href: "/", label: "Практика", icon: BookOpen, view: "catalogue" },
  { href: "/paths", label: "Учебные маршруты", icon: Route, view: "paths" },
  { href: "/history", label: "Мои попытки", icon: History, view: "history" },
  {
    href: "/method",
    label: "Как это работает",
    icon: Lightbulb,
    view: "method",
  },
] as const;
const short = {
    probability: "Вероятности",
    statistics: "Статистика",
    linear: "Линейная алгебра",
  },
  letters = { probability: "P", statistics: "σ", linear: "λ" };
async function api<T>(url: string, options?: RequestInit): Promise<T> {
  let r = await fetch(url, options);
  if (r.status === 202 && (url === "/api/transcribe" || url === "/api/grade")) {
    const { jobId } = (await r.json()) as { jobId: string };
    const deadline = Date.now() + 245000;
    do {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      r = await fetch("/api/defense/result?id=" + encodeURIComponent(jobId), {
        cache: "no-store",
      });
      if (r.status !== 202) break;
    } while (Date.now() < deadline);
    if (r.status === 202)
      throw new Error("Истекло время ожидания ответа с Mac.");
  }
  const data = (await r.json()) as { error?: string };
  if (!r.ok) throw new Error(data.error ?? "Не удалось выполнить запрос");
  return data as T;
}
const post = (data: unknown) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});
function exportJson(data: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Application({
  problems,
  view = "catalogue",
  problemId,
}: {
  problems: Problem[];
  view?: View;
  problemId?: string;
}) {
  const [status, setStatus] = useState<Status | null>(null),
    [attempts, setAttempts] = useState<Attempt[]>([]),
    [historyError, setHistoryError] = useState("");
  const [progress, setProgress] = useState<Progress | null>(null),
    [mobile, setMobile] = useState(false);
  const [menu, setMenu] = useState(false),
    [query, setQuery] = useState(""),
    [topic, setTopic] = useState<Topic | "all">("all"),
    [difficulty, setDifficulty] = useState("all"),
    [limit, setLimit] = useState(8);
  const [text, setText] = useState(""),
    [draftLoaded, setDraftLoaded] = useState(false),
    [draftSaved, setDraftSaved] = useState(false),
    [error, setError] = useState("");
  const [busy, setBusy] = useState<"grade" | "photo" | null>(null),
    [result, setResult] = useState<Attempt | null>(null),
    [example, setExample] = useState(false);
  const [image, setImage] = useState<string | null>(null),
    [transcript, setTranscript] = useState<string | null>(null),
    [warnings, setWarnings] = useState<string[]>([]),
    [readable, setReadable] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false),
    [deleting, setDeleting] = useState(false);
  const [defenseCode, setDefenseCode] = useState("");
  const [defenseNotice, setDefenseNotice] = useState("");
  const [authorizationKey, setAuthorizationKey] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [connectionNotice, setConnectionNotice] = useState("");
  const [connectionError, setConnectionError] = useState("");
  const file = useRef<HTMLInputElement>(null),
    problem = problems.find((p) => p.id === problemId);
  const solved = new Set(
    progress?.solvedIds ??
      attempts
        .filter(
          (a) =>
            a.grade.status === "graded" && a.grade.score === a.grade.maxScore,
        )
        .map((a) => a.problemId),
  );
  const attempted = new Set(
    progress?.attemptedIds ?? attempts.map((a) => a.problemId),
  );
  const labels = {
    catalogue: "Каталог задач",
    practice: problem?.title ?? "Задача",
    paths: "Учебные маршруты",
    history: "Мои попытки",
    method: "Как это работает",
    settings: "Настройки",
  };
  useEffect(() => {
    let active = true;
    api<Status>("/api/status")
      .then((s) => {
        if (active) setStatus(s);
        if (s.signedIn)
          return api<{ attempts: Attempt[]; progress: Progress }>(
            "/api/attempts",
          ).then((a) => {
            if (active) {
              setAttempts(a.attempts);
              setProgress(a.progress);
            }
          });
      })
      .catch((e) => {
        if (active) setHistoryError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!problem) return;
    try {
      setText(localStorage.getItem(`shag-draft-${problem.id}`) ?? "");
    } catch {}
    setDraftLoaded(true);
  }, [problem]);
  useEffect(() => {
    if (!problem || !draftLoaded) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(`shag-draft-${problem.id}`, text);
        setDraftSaved(true);
      } catch {
        setDraftSaved(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [text, problem, draftLoaded]);
  useEffect(() => {
    const media = matchMedia("(max-width:650px)");
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener("change", update);
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    document.addEventListener("keydown", escape);
    return () => {
      media.removeEventListener("change", update);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  const filtered = useMemo(
    () =>
      problems.filter(
        (p) =>
          (topic === "all" || p.topic === topic) &&
          (difficulty === "all" || p.difficulty === difficulty) &&
          `${p.title} ${p.tags.join(" ")} ${p.id}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      ),
    [problems, topic, difficulty, query],
  );
  async function submit() {
    if (!problem || !text.trim() || busy) return;
    setBusy("grade");
    setError("");
    setExample(false);
    try {
      const data = await api<{
        attempt: Attempt;
        persisted: boolean;
        warning?: string;
      }>("/api/grade", post({ problemId: problem.id, text }));
      setResult(data.attempt);
      if (data.persisted !== false) {
        setAttempts((a) => [data.attempt, ...a].slice(0, 200));
        setProgress((p) => ({
          totalAttempts: (p?.totalAttempts ?? attempts.length) + 1,
          attemptedIds: [
            ...new Set([...(p?.attemptedIds ?? attempted), problem.id]),
          ],
          solvedIds: [
            ...new Set([
              ...(p?.solvedIds ?? solved),
              ...(data.attempt.grade.score === data.attempt.grade.maxScore
                ? [problem.id]
                : []),
            ]),
          ],
        }));
      }
      if (data.warning) setError(data.warning);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function choosePhoto(selected?: File) {
    if (!selected) return;
    setError("");
    setTranscript(null);
    setWarnings([]);
    if (!["image/jpeg", "image/png", "image/webp"].includes(selected.type)) {
      setError("Выберите JPEG, PNG или WebP.");
      return;
    }
    if (selected.size > 5 * 1024 * 1024) {
      setError("Фотография должна быть меньше 5 MB.");
      return;
    }
    try {
      let photo: Blob = selected;
      if (selected.type === "image/webp") {
        const bitmap = await createImageBitmap(selected);
        try {
          if (bitmap.width * bitmap.height > 25_000_000)
            throw new Error(
              "Слишком большое разрешение фотографии. Уменьшите её до 25 мегапикселей.",
            );
          const canvas = document.createElement("canvas");
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const context = canvas.getContext("2d");
          if (!context)
            throw new Error(
              "Не удалось преобразовать WebP. Выберите JPEG или PNG.",
            );
          context.drawImage(bitmap, 0, 0);
          photo = await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob(
              (blob) =>
                blob
                  ? resolve(blob)
                  : reject(new Error("Не удалось преобразовать WebP")),
              "image/png",
            ),
          );
        } finally {
          bitmap.close();
        }
      }
      if (photo.size > 5 * 1024 * 1024)
        throw new Error(
          "После преобразования фотография больше 5 MB. Уменьшите её или выберите JPEG.",
        );
      const url = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = () => reject(new Error("Не удалось открыть фотографию"));
        r.readAsDataURL(photo);
      });
      setImage(url);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function connectProvider() {
    if (connecting || !authorizationKey.trim()) return;
    setConnecting(true);
    setConnectionError("");
    setConnectionNotice("");
    try {
      await api("/api/provider", post({ authorizationKey }));
      setAuthorizationKey("");
      setStatus(await api<Status>("/api/status"));
      setConnectionNotice(
        "GigaChat подключён: ключ проверен и сохранён в зашифрованном виде. Можно проверить текст или фото.",
      );
    } catch (e) {
      setConnectionError((e as Error).message);
    } finally {
      setConnecting(false);
    }
  }
  async function disconnectProvider() {
    setConnecting(true);
    setConnectionError("");
    setConnectionNotice("");
    try {
      await api("/api/provider", { method: "DELETE" });
      setAuthorizationKey("");
      setStatus(await api<Status>("/api/status"));
      setConnectionNotice(
        "Ключ удалён из «Шага». Для отзыва ключа у провайдера откройте Studio.",
      );
    } catch (e) {
      setConnectionError((e as Error).message);
    } finally {
      setConnecting(false);
    }
  }
  async function recognize() {
    if (!image || busy) return;
    setBusy("photo");
    setError("");
    try {
      const data = await api<{
        text: string;
        warnings: string[];
        readable: boolean;
      }>("/api/transcribe", post({ image }));
      setTranscript(data.text);
      setWarnings(data.warnings);
      setReadable(data.readable);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  function confirmTranscript() {
    if (!transcript?.trim() || !readable) return;
    setText(transcript);
    setImage(null);
    setTranscript(null);
    setResult(null);
    setExample(false);
  }
  async function removeHistory() {
    setDeleting(true);
    try {
      await api("/api/attempts", { method: "DELETE" });
      setAttempts([]);
      setProgress({ totalAttempts: 0, attemptedIds: [], solvedIds: [] });
      setConfirmDelete(false);
      setHistoryError("");
    } catch (e) {
      setHistoryError((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }
  return (
    <div className="app-shell">
      <button
        className="mobile-toggle icon-button"
        aria-label="Открыть меню"
        onClick={() => setMenu(!menu)}
      >
        <Menu />
      </button>
      {menu && (
        <button
          className="sidebar-shade"
          aria-label="Закрыть меню"
          onClick={() => setMenu(false)}
        />
      )}
      <aside
        className={`sidebar ${menu ? "open" : ""}`}
        inert={mobile && !menu}
      >
        <a className="brand" href="/" aria-label="Шаг — главная">
          <span className="brand-symbol">ш</span>
          <span>
            шаг<span className="brand-dot">.</span>
          </span>
        </a>
        <p className="brand-caption">Математика. С пониманием.</p>
        <div className="workspace-label">ТВОЯ ПРАКТИКА</div>
        <nav aria-label="Основная навигация">
          {navigation.map((r) => (
            <a
              key={r.href}
              href={r.href}
              className={
                view === r.view ||
                (view === "practice" && r.view === "catalogue")
                  ? "nav-link active"
                  : "nav-link"
              }
            >
              <r.icon size={18} />
              {r.label}
              {r.view === "catalogue" && <span className="nav-count">24</span>}
            </a>
          ))}
        </nav>
        <div className="sidebar-note">
          <span className="note-star">✳</span>
          <strong>Важен каждый шаг</strong>
          <p>
            Верный ответ — начало.
            <br />
            Понимание — результат.
          </p>
          <a href="/method">
            О нашей проверке
            <ArrowUpRight size={14} />
          </a>
        </div>
        <div className="sidebar-bottom">
          <a
            href="/settings"
            className={`nav-link ${view === "settings" ? "active" : ""}`}
          >
            <Settings size={18} />
            Настройки
          </a>
          <a
            className="profile"
            href={
              status?.signedIn ? "/history" : "/signin-with-chatgpt?return_to=/"
            }
            target={status?.signedIn ? undefined : "_top"}
          >
            <span className="avatar">{status?.signedIn ? "Я" : "↗"}</span>
            <span>
              <strong>
                {status?.signedIn ? "Моя практика" : "Войти в аккаунт"}
              </strong>
              <small>
                {status?.signedIn
                  ? "История сохраняется"
                  : "Сохраняй свой прогресс"}
              </small>
            </span>
            <ChevronRight size={15} />
          </a>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div>
            <span>Тренажёр</span>
            <ChevronRight size={13} />
            <strong>{labels[view]}</strong>
          </div>
          <a href="/paths" className="topbar-link">
            Готовимся к ML / DS
            <ArrowUpRight size={14} />
          </a>
        </header>
        <main
          className={`main-content ${view === "practice" ? "practice-main" : ""}`}
        >
          {view === "catalogue" && (
            <>
              <section className="hero">
                <div className="hero-copy">
                  <span className="eyebrow">
                    <i />
                    МАТЕМАТИКА ДЛЯ ML И DATA SCIENCE
                  </span>
                  <h1>
                    Думай глубже.
                    <br />
                    Решай <span>по шагам.</span>
                  </h1>
                  <p>
                    Задачи, которые учат рассуждать.
                    <br />
                    Решай на бумаге или здесь — разбирай ошибки и двигайся
                    дальше.
                  </p>
                  <a href="/practice/p01" className="button primary">
                    Начать практику
                    <ArrowUpRight size={18} />
                  </a>
                  <div className="hero-meta">
                    <span>
                      <BookOpen size={14} />
                      24 задачи
                    </span>
                    <i />
                    <span>3 направления</span>
                    <i />
                    <span>В своём темпе</span>
                  </div>
                </div>
                <div className="hero-art" aria-hidden="true">
                  <div className="art-grid" />
                  <span className="art-label">ОТ ИДЕИ К РЕШЕНИЮ</span>
                  <svg viewBox="0 0 360 230">
                    <path
                      d="M25 184 C90 184 86 69 157 80 S224 143 302 30"
                      fill="none"
                      stroke="#d1c9bd"
                      strokeWidth="1.5"
                      strokeDasharray="4 5"
                    />
                    <path
                      d="M25 184 C90 184 86 69 157 80 S224 143 302 30"
                      fill="none"
                      stroke="#dc693b"
                      strokeWidth="2.5"
                      strokeDasharray="240 500"
                    />
                    <circle
                      cx="25"
                      cy="184"
                      r="7"
                      fill="#f7f5ef"
                      stroke="#272a25"
                      strokeWidth="2"
                    />
                    <circle cx="157" cy="80" r="7" fill="#dc693b" />
                    <circle cx="302" cy="30" r="8" fill="#272a25" />
                    <text x="14" y="213">
                      вопрос
                    </text>
                    <text x="126" y="59">
                      рассуждение
                    </text>
                    <text x="264" y="63">
                      понимание
                    </text>
                  </svg>
                  <div className="formula-card">
                    <span>МАЛЕНЬКИЙ ШАГ, БОЛЬШОЕ ПОНИМАНИЕ</span>
                    <MathText
                      text={"$P(A\\mid B)=\\frac{P(B\\mid A)P(A)}{P(B)}$"}
                    />
                  </div>
                  <span className="art-scribble">
                    а что, если подумать иначе?
                  </span>
                </div>
              </section>
              <section className="catalogue-section">
                <div className="section-title">
                  <div>
                    <h2>
                      Задачи для твоего следующего шага
                      <span className="small-dot">.</span>
                    </h2>
                    <p>Выбирай тему, пробуй подходы, возвращайся к сложному.</p>
                  </div>
                  <span className="subtle-counter">
                    {solved.size} / 24 решено
                  </span>
                </div>
                <div
                  className="topic-tabs"
                  role="group"
                  aria-label="Тема задач"
                >
                  {(
                    ["all", "probability", "statistics", "linear"] as const
                  ).map((t) => (
                    <button
                      key={t}
                      className={topic === t ? "selected" : ""}
                      onClick={() => {
                        setTopic(t);
                        setLimit(8);
                      }}
                    >
                      {t === "all" ? "Все задачи" : short[t]}
                      <span>{t === "all" ? 24 : 8}</span>
                    </button>
                  ))}
                </div>
                <div className="filter-row">
                  <label className="search-box">
                    <Search size={17} />
                    <input
                      aria-label="Поиск задач"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setLimit(8);
                      }}
                      placeholder="Найти задачу или тему"
                    />
                    {query && (
                      <button
                        className="icon-button"
                        onClick={() => setQuery("")}
                        aria-label="Очистить поиск"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </label>
                  <label className="difficulty-select">
                    <SlidersHorizontal size={15} />
                    <select
                      aria-label="Сложность"
                      value={difficulty}
                      onChange={(e) => {
                        setDifficulty(e.target.value);
                        setLimit(8);
                      }}
                    >
                      <option value="all">Любая сложность</option>
                      {Object.entries(difficulties).map(([v, t]) => (
                        <option key={v} value={v}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={13} />
                  </label>
                  <span className="found-count">
                    Найдено: {filtered.length}
                  </span>
                </div>
                <div className="task-table">
                  <div className="table-heading">
                    <span>ЗАДАЧА</span>
                    <span>СЛОЖНОСТЬ</span>
                    <span>ВРЕМЯ</span>
                    <span />
                  </div>
                  {filtered.slice(0, limit).map((p) => (
                    <a
                      href={`/practice/${p.id}`}
                      className="task-row"
                      key={p.id}
                    >
                      <div className="task-info">
                        <span className={`topic-icon ${p.topic}`}>
                          {solved.has(p.id) ? (
                            <Check size={19} />
                          ) : (
                            letters[p.topic]
                          )}
                        </span>
                        <div>
                          <h3>
                            {p.title}
                            {attempted.has(p.id) && !solved.has(p.id) && (
                              <span
                                className="attempt-dot"
                                title="Есть попытки"
                              />
                            )}
                          </h3>
                          <p>{p.tags.join(" · ")}</p>
                        </div>
                      </div>
                      <span className={`difficulty ${p.difficulty}`}>
                        <i />
                        {difficulties[p.difficulty]}
                      </span>
                      <span className="task-time">
                        <Clock size={13} />
                        {p.minutes} мин
                      </span>
                      <ArrowUpRight size={17} className="row-arrow" />
                    </a>
                  ))}
                  {!filtered.length && (
                    <div className="empty-state">
                      <Search size={30} />
                      <h3>Такой задачи пока нет</h3>
                      <p>Попробуй другую тему или убери фильтры.</p>
                      <button
                        className="button secondary"
                        onClick={() => {
                          setQuery("");
                          setTopic("all");
                          setDifficulty("all");
                        }}
                      >
                        Сбросить фильтры
                      </button>
                    </div>
                  )}
                </div>
                {limit < filtered.length && (
                  <button
                    className="show-more"
                    onClick={() => setLimit((l) => l + 8)}
                  >
                    Показать ещё задачи
                    <ChevronDown size={16} />
                  </button>
                )}
              </section>
              <section className="bottom-banner">
                <div className="banner-icon">
                  <Route size={25} />
                </div>
                <div>
                  <h3>Не знаешь, с чего начать?</h3>
                  <p>
                    Собрали задачи в маршруты — от основ до уверенного решения.
                  </p>
                </div>
                <a href="/paths">
                  Выбрать маршрут
                  <ArrowRight size={17} />
                </a>
              </section>
            </>
          )}
          {view === "practice" && problem && (
            <>
              <a className="back-link" href="/">
                <ArrowLeft size={15} />К задачам
              </a>
              <div className="problem-heading">
                <div className="problem-tags">
                  <span className={`topic-chip ${problem.topic}`}>
                    {topics[problem.topic]}
                  </span>
                  <span className={`difficulty ${problem.difficulty}`}>
                    <i />
                    {difficulties[problem.difficulty]}
                  </span>
                  <span className="task-time">
                    <Clock size={14} />
                    {problem.minutes} мин
                  </span>
                </div>
                <h1>{problem.title}</h1>
              </div>
              <div className="practice-grid">
                <section className="problem-panel">
                  <span className="eyebrow">
                    УСЛОВИЕ · {problem.id.toUpperCase()}
                  </span>
                  <div className="problem-statement">
                    <MathText text={problem.statement} />
                  </div>
                  <div className="problem-question">
                    <MathText text={problem.question} />
                  </div>
                  <div className="policy-card">
                    <ShieldCheck size={20} />
                    <div>
                      <strong>Оцениваем ход мысли</strong>
                      <p>
                        До {problem.maxScore} баллов за полное решение. Только
                        правильный ответ — до {problem.answerOnlyMax} баллов.
                        Другой корректный способ тоже подходит.
                      </p>
                    </div>
                  </div>
                  <details className="hint">
                    <summary>
                      <Lightbulb size={17} />
                      Небольшая подсказка
                      <ChevronDown size={15} />
                    </summary>
                    <p>
                      <MathText text={problem.hint} />
                    </p>
                  </details>
                  <div className="prerequisites">
                    <span className="eyebrow">ПРИГОДИТСЯ</span>
                    <div>
                      {problem.prerequisites.map((t) => (
                        <span key={t}>{t}</span>
                      ))}
                    </div>
                  </div>
                  {problem.id === "p01" && (
                    <button
                      className="example-link"
                      onClick={() => {
                        setExample(true);
                        setResult(null);
                      }}
                    >
                      Посмотреть пример проверки
                      <ArrowUpRight size={15} />
                    </button>
                  )}
                </section>
                <section className="editor-panel">
                  <div className="editor-header">
                    <h2>Твоё решение</h2>
                    <span>
                      <FileText size={14} />
                      Текст или LaTeX
                    </span>
                  </div>
                  <p className="editor-intro">
                    Покажи, как ты пришёл к ответу. Можно писать обычным
                    текстом.
                  </p>
                  <textarea
                    className="solution-editor"
                    disabled={busy === "grade"}
                    aria-label="Текст решения"
                    value={text}
                    maxLength={16000}
                    onChange={(e) => {
                      setText(e.target.value);
                      setDraftSaved(false);
                      setResult(null);
                      setExample(false);
                    }}
                    placeholder={
                      "1. Обозначу события…\n2. Воспользуюсь формулой…\n3. Получаю ответ…"
                    }
                  />
                  <div className="editor-meta">
                    <span>
                      {draftSaved
                        ? "Черновик сохранён на устройстве"
                        : "Черновик на этом устройстве"}
                    </span>
                    <span>{text.length} / 16000</span>
                  </div>
                  <div className="editor-actions">
                    <input
                      ref={file}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      hidden
                      onChange={(e) => {
                        void choosePhoto(e.target.files?.[0]).catch(() =>
                          setError("Не удалось открыть фотографию"),
                        );
                        e.target.value = "";
                      }}
                    />
                    <button
                      className="button secondary"
                      disabled={!!busy}
                      onClick={() => file.current?.click()}
                    >
                      <Upload size={16} />
                      Фото решения
                    </button>
                    <button
                      className="button primary"
                      disabled={
                        !text.trim() ||
                        !!busy ||
                        !status?.configured ||
                        !status.signedIn
                      }
                      onClick={submit}
                    >
                      {busy === "grade" ? (
                        <LoaderCircle size={17} className="spin" />
                      ) : (
                        <Sparkles size={17} />
                      )}{" "}
                      {busy === "grade" ? "Проверяем…" : "Проверить решение"}
                    </button>
                  </div>
                  {status && !status.configured && (
                    <div className="notice">
                      <Lightbulb size={17} />
                      <p>
                        AI-проверка пока не подключена. Можно решать задачи,
                        сохранять черновики и изучать пример обратной связи.{" "}
                        <a href="/settings">Подробнее</a>
                      </p>
                    </div>
                  )}
                  {status && !status.signedIn && (
                    <div className="notice">
                      <p>
                        <a
                          href={`/signin-with-chatgpt?return_to=/practice/${problem.id}`}
                          target="_top"
                        >
                          Войди в аккаунт
                        </a>
                        , чтобы сохранять попытки.
                      </p>
                    </div>
                  )}
                  <p className="fine-print">
                    При проверке текст отправляется провайдеру AI. В сеансе
                    защиты фото передаётся на Mac в зашифрованном виде и
                    удаляется из очереди при получении.
                  </p>
                </section>
              </div>
              {error && (
                <div role="alert" className="error-box">
                  {error}
                </div>
              )}
              {image && (
                <section className="photo-panel">
                  <div className="section-title">
                    <h2>Проверь распознанную запись</h2>
                    <button
                      className="icon-button"
                      aria-label="Закрыть фотографию"
                      onClick={() => {
                        setImage(null);
                        setTranscript(null);
                      }}
                    >
                      <X size={20} />
                    </button>
                  </div>
                  <div className="photo-grid">
                    <img src={image} alt="Загруженное решение" />
                    <div>
                      {transcript === null ? (
                        <>
                          <p>
                            Сначала распознаем текст, затем ты сможешь его
                            исправить. Оценивание начнётся только после
                            подтверждения.
                          </p>
                          <button
                            className="button primary"
                            disabled={
                              !!busy ||
                              !status?.visionConfigured ||
                              !status.signedIn
                            }
                            onClick={recognize}
                          >
                            {busy === "photo" ? (
                              <LoaderCircle size={17} className="spin" />
                            ) : (
                              <FileText size={17} />
                            )}
                            Распознать
                          </button>
                          {!status?.visionConfigured && (
                            <p className="muted">
                              Распознавание пока не подключено. Можно переписать
                              решение в текстовое поле.
                            </p>
                          )}
                        </>
                      ) : (
                        <>
                          <label className="field-label" htmlFor="transcript">
                            Распознанный текст — исправь при необходимости
                          </label>
                          <textarea
                            id="transcript"
                            value={transcript}
                            onChange={(e) => setTranscript(e.target.value)}
                            maxLength={16000}
                          />
                          {warnings.map((w) => (
                            <p key={w} className="warning">
                              {w}
                            </p>
                          ))}
                          {!readable && (
                            <div className="notice">
                              <p>
                                Снимок недостаточно читаем. Загрузи более чёткую
                                фотографию или перепиши решение вручную.
                              </p>
                            </div>
                          )}
                          <button
                            className="button primary"
                            disabled={!readable || !transcript.trim()}
                            onClick={confirmTranscript}
                          >
                            <Check size={16} />
                            Подтвердить текст
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </section>
              )}
              {(result || example) && (
                <div className="result-area">
                  {example && (
                    <p className="example-banner">
                      Пример для задачи о тесте: отправлено «Ответ: 2/13». Он
                      подготовлен заранее и не оценивает текст в редакторе.
                    </p>
                  )}
                  <GradeResult
                    grade={example ? exampleGrade : result!.grade}
                    trace={result?.trace}
                    example={example}
                  />
                  {result && (
                    <div className="result-footer">
                      <button
                        className="button secondary"
                        onClick={() =>
                          exportJson(result, `shag-${result.id}.json`)
                        }
                      >
                        <Download size={15} />
                        Сохранить результат
                      </button>
                      <a
                        className="button secondary"
                        href={`/practice/${problems.find((p) => p.topic === problem.topic && p.id !== problem.id && !solved.has(p.id))?.id ?? "p01"}`}
                      >
                        Следующая задача
                        <ArrowRight size={16} />
                      </a>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
          {view === "paths" && (
            <>
              <div className="page-heading">
                <span className="eyebrow">ПРАКТИКА С НАПРАВЛЕНИЕМ</span>
                <h1>
                  От основ к уверенности<span className="small-dot">.</span>
                </h1>
                <p>
                  Три маршрута для математической части ML/DS-собеседований. Иди
                  в своём темпе.
                </p>
              </div>
              <div className="path-grid">
                {(["probability", "statistics", "linear"] as const).map(
                  (t, i) => {
                    const tasks = problems.filter((p) => p.topic === t),
                      done = tasks.filter((p) => solved.has(p.id)).length;
                    return (
                      <section className={`path-card ${t}`} key={t}>
                        <div className="path-card-top">
                          <span className="topic-icon">{letters[t]}</span>
                          <span>МАРШРУТ 0{i + 1}</span>
                        </div>
                        <h2>{topics[t]}</h2>
                        <p>
                          {
                            [
                              "От условной вероятности к ожиданиям и распределениям. Учимся выбирать правильную модель.",
                              "От оценок параметров к проверке гипотез. Учимся делать выводы, которые поддерживают данные.",
                              "От проекций к PCA и регуляризации. Разбираемся с математикой, на которой стоят ML-модели.",
                            ][i]
                          }
                        </p>
                        <div className="path-progress">
                          <span>{done} из 8 решено полностью</span>
                          <div>
                            <i style={{ width: `${(done / 8) * 100}%` }} />
                          </div>
                        </div>
                        <ol>
                          {tasks.map((p) => (
                            <li key={p.id}>
                              <a href={`/practice/${p.id}`}>
                                <span>
                                  {solved.has(p.id) ? (
                                    <Check size={13} />
                                  ) : (
                                    p.id.slice(1)
                                  )}
                                </span>
                                {p.title}
                                <ChevronRight size={13} />
                              </a>
                            </li>
                          ))}
                        </ol>
                        <a
                          href={`/practice/${tasks.find((p) => !solved.has(p.id))?.id ?? tasks[0].id}`}
                          className="button dark"
                        >
                          {done ? "Продолжить" : "Начать маршрут"}
                          <ArrowUpRight size={17} />
                        </a>
                      </section>
                    );
                  },
                )}
              </div>
              <div className="notice">
                <Route size={18} />
                <p>
                  Маршруты составлены по темам и сложности. Прогресс считается
                  по сохранённым попыткам с полным баллом.
                </p>
              </div>
            </>
          )}
          {view === "history" && (
            <>
              <div className="page-heading">
                <span className="eyebrow">УЧИМСЯ НА СВОИХ РЕШЕНИЯХ</span>
                <h1>
                  Каждая попытка — шаг вперёд
                  <span className="small-dot">.</span>
                </h1>
                <p>
                  Возвращайся к обратной связи, исправляй ошибки и замечай
                  прогресс.
                </p>
              </div>
              <div className="history-summary">
                <div>
                  <span>Попыток</span>
                  <strong>{progress?.totalAttempts ?? attempts.length}</strong>
                </div>
                <div>
                  <span>Задач попробовано</span>
                  <strong>{attempted.size}</strong>
                </div>
                <div>
                  <span>Решено полностью</span>
                  <strong>
                    {solved.size}
                    <small> / 24</small>
                  </strong>
                </div>
              </div>
              {historyError && (
                <div className="error-box" role="alert">
                  {historyError}
                </div>
              )}
              {!attempts.length ? (
                <div className="empty-state history-empty">
                  <History size={36} />
                  <h2>Здесь будут твои решения</h2>
                  <p>
                    После первой AI-проверки появятся баллы, комментарии и
                    история попыток.
                  </p>
                  <a
                    href={
                      status && !status.signedIn
                        ? "/signin-with-chatgpt?return_to=/history"
                        : "/"
                    }
                    target={status && !status.signedIn ? "_top" : undefined}
                    className="button primary"
                  >
                    {status && !status.signedIn
                      ? "Войти в аккаунт"
                      : "Выбрать задачу"}
                    <ArrowUpRight size={17} />
                  </a>
                </div>
              ) : (
                <>
                  <div className="history-tools">
                    <span className="muted">
                      Последние {attempts.length} попыток · максимум 200
                    </span>
                    <button
                      className="text-button"
                      onClick={() => exportJson(attempts, "shag-history.json")}
                    >
                      <Download size={15} />
                      Экспорт
                    </button>
                    <button
                      className="text-button danger"
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 size={15} />
                      Удалить историю
                    </button>
                  </div>
                  {confirmDelete && (
                    <div className="error-box">
                      <strong>Удалить все сохранённые попытки?</strong>
                      <p>
                        Баллы и тексты решений будут удалены без восстановления.
                        Черновики останутся.
                      </p>
                      <button
                        className="button secondary"
                        onClick={() => setConfirmDelete(false)}
                      >
                        Отмена
                      </button>{" "}
                      <button
                        className="button dark"
                        disabled={deleting}
                        onClick={removeHistory}
                      >
                        {deleting ? "Удаляем…" : "Удалить попытки"}
                      </button>
                    </div>
                  )}
                  {attempts.map((a) => (
                    <details className="history-item" key={a.id}>
                      <summary>
                        <span className="topic-icon">
                          <FileText size={17} />
                        </span>
                        <span>
                          <strong>
                            {problems.find((p) => p.id === a.problemId)
                              ?.title ?? a.problemId}
                          </strong>
                          <small>
                            {new Date(a.createdAt).toLocaleString("ru-RU")} ·{" "}
                            {a.model}
                          </small>
                        </span>
                        <b>
                          {a.grade.score === null
                            ? "Нужна проверка"
                            : `${a.grade.score} / ${a.grade.maxScore}`}
                        </b>
                        <ChevronDown size={16} />
                      </summary>
                      <div className="history-body">
                        <h3>Твоя запись</h3>
                        <pre>{a.text}</pre>
                        <GradeResult grade={a.grade} trace={a.trace} />
                        <a
                          className="button secondary"
                          href={`/practice/${a.problemId}`}
                        >
                          Решить ещё раз
                          <ArrowRight size={15} />
                        </a>
                      </div>
                    </details>
                  ))}
                </>
              )}
            </>
          )}
          {view === "method" && (
            <>
              <div className="page-heading">
                <span className="eyebrow">
                  ОБРАТНАЯ СВЯЗЬ, КОТОРАЯ ПОМОГАЕТ
                </span>
                <h1>
                  Понимание важнее совпадения
                  <span className="small-dot">.</span>
                </h1>
                <p>
                  Мы смотрим на ход мысли и объясняем оценку. У задачи может
                  быть больше одного правильного решения.
                </p>
              </div>
              <div className="method-grid">
                {[
                  {
                    icon: FileText,
                    title: "01. Реши удобным способом",
                    text: "Пиши текстом или загрузи фотографию. После распознавания проверь запись: ошибка в символе может изменить смысл.",
                  },
                  {
                    icon: ShieldCheck,
                    title: "02. Получи оценку по критериям",
                    text: "Модель оценивает подход, обоснование и вывод. Баллы складывает сервер. Только ответ даёт максимум 2 из 10 баллов.",
                  },
                  {
                    icon: ArrowUpRight,
                    title: "03. Вернись к сложному месту",
                    text: "Исправь решение и попробуй ещё раз. Другой корректный подход должен засчитываться наравне с эталонным.",
                  },
                ].map((s) => (
                  <section key={s.title}>
                    <s.icon size={24} />
                    <h2>{s.title}</h2>
                    <p>{s.text}</p>
                  </section>
                ))}
              </div>
              <div className="method-example">
                <div>
                  <span className="eyebrow">КАК ВЫГЛЯДИТ ОБРАТНАЯ СВЯЗЬ</span>
                  <h2>Правильное число — ещё не всё</h2>
                  <p>
                    Задача «Тест с неожиданным результатом». Отправленная
                    запись:
                  </p>
                  <div className="sample-submission">Ответ: 2/13</div>
                  <p>
                    Это подготовленный пример интерфейса. Он не является
                    измерением качества модели.
                  </p>
                  <a href="/practice/p01" className="button secondary">
                    Попробовать задачу
                    <ArrowUpRight size={16} />
                  </a>
                </div>
                <GradeResult grade={exampleGrade} example />
              </div>
              <div className="notice">
                <Lightbulb size={20} />
                <p>
                  При неоднозначной записи или невозможности надёжно проверить
                  аргумент сервис должен попросить уточнение и оставить работу
                  без балла. Для официальных оценок нужен проверяющий человек.
                </p>
              </div>
            </>
          )}
          {view === "settings" && (
            <>
              <div className="page-heading">
                <span className="eyebrow">ТВОЯ РАБОЧАЯ СРЕДА</span>
                <h1>
                  Настройки практики<span className="small-dot">.</span>
                </h1>
                <p>Статус проверки и то, как хранятся твои решения.</p>
              </div>
              {status?.defenseAvailable && (
                <section className="settings-card">
                  <h2>Сеанс защиты</h2>
                  <p>
                    {status.defense
                      ? "Mac подключён. Откройте задачу и отправьте своё решение."
                      : "Войдите и введите одноразовый код ведущего. Текст или фото передаётся его Mac через зашифрованную очередь, затем обрабатывается GigaChat. Расшифровку фото можно исправить перед оцениванием."}
                  </p>
                  {!status.signedIn && (
                    <a
                      className="button primary"
                      target="_top"
                      href="/signin-with-chatgpt?return_to=/settings"
                    >
                      Войти через ChatGPT
                    </a>
                  )}
                  {status.signedIn && !status.defense && (
                    <form
                      className="provider-form"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setDefenseNotice("");
                        try {
                          await api(
                            "/api/defense/join",
                            post({ code: defenseCode.trim() }),
                          );
                          setDefenseCode("");
                          setStatus(await api<Status>("/api/status"));
                        } catch (e) {
                          setDefenseNotice((e as Error).message);
                        }
                      }}
                    >
                      <label htmlFor="defense-code">Код ведущего</label>
                      <input
                        id="defense-code"
                        value={defenseCode}
                        onChange={(e) => setDefenseCode(e.target.value)}
                        autoComplete="off"
                        required
                        maxLength={32}
                      />
                      <button className="button primary">Войти в сеанс</button>
                    </form>
                  )}
                  {status.defense && (
                    <a href="/practice/p01" className="button primary">
                      Открыть задачу
                    </a>
                  )}
                  {defenseNotice && <p role="alert">{defenseNotice}</p>}
                </section>
              )}
              <section className="settings-card">
                <h2>
                  <Sparkles size={21} />
                  AI-проверка
                </h2>
                <div className="setting-row">
                  <span>Проверка текстовых решений</span>
                  <strong
                    className={status?.configured ? "status-on" : "status-off"}
                  >
                    {status === null
                      ? "Проверяем…"
                      : status.configured
                        ? "Настроена"
                        : "Не подключена"}
                  </strong>
                </div>
                <div className="setting-row">
                  <span>Распознавание фотографий</span>
                  <strong>
                    {status?.visionConfigured ? "Настроено" : "Не подключено"}
                  </strong>
                </div>
                {status?.model && (
                  <div className="setting-row">
                    <span>Модель</span>
                    <code>{status.model}</code>
                  </div>
                )}
                {status?.defenseAvailable ? (
                  <p>
                    Живая проверка доступна участнику активного сеанса защиты с
                    Mac.
                  </p>
                ) : status?.provider === "gigachat" ? (
                  <div className="provider-setup">
                    <h3>GigaChat · учебное подключение</h3>
                    <p>
                      Используется личный доступ Freemium. Запросы расходуют его
                      бесплатную квоту; при ограничении проверка остановится.
                      Покупка пакетов в приложении не предусмотрена.
                    </p>
                    {status.setupAvailable &&
                    status.signedIn &&
                    !status.defense ? (
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          void connectProvider();
                        }}
                      >
                        <label htmlFor="gigachat-key">
                          Authorization key из Studio
                        </label>
                        <input
                          id="gigachat-key"
                          type="password"
                          aria-describedby="key-privacy"
                          disabled={connecting}
                          autoComplete="off"
                          spellCheck={false}
                          maxLength={2048}
                          value={authorizationKey}
                          onChange={(event) =>
                            setAuthorizationKey(event.target.value)
                          }
                          placeholder={
                            status.configured
                              ? "Новый ключ для замены текущего"
                              : "Вставьте ключ авторизации"
                          }
                          required
                        />
                        <p id="key-privacy">
                          Ключ отправляется на сервер «Шага» по HTTPS и хранится
                          зашифрованным с привязкой к вашему аккаунту. Он не
                          сохраняется в браузере и не возвращается из API. Не
                          вставляйте сюда Access token или Client Secret.
                        </p>
                        <div className="provider-actions">
                          <button
                            className="button primary"
                            disabled={connecting || !authorizationKey.trim()}
                          >
                            {connecting
                              ? "Проверяем подключение…"
                              : status.configured
                                ? "Заменить ключ"
                                : "Подключить GigaChat"}
                          </button>
                          {status.configured && (
                            <button
                              type="button"
                              className="button secondary"
                              disabled={connecting}
                              onClick={() => void disconnectProvider()}
                            >
                              Удалить ключ из «Шага»
                            </button>
                          )}
                        </div>
                      </form>
                    ) : (
                      <p>
                        {status.signedIn
                          ? "Серверное хранение ключей пока не настроено."
                          : "Войдите в аккаунт, чтобы подключить свой ключ."}
                      </p>
                    )}
                    {connectionError && (
                      <p role="alert" className="provider-error">
                        {connectionError}
                      </p>
                    )}
                    {connectionNotice && (
                      <p role="status" className="provider-success">
                        {connectionNotice}
                      </p>
                    )}
                  </div>
                ) : (
                  <p>
                    Для запуска AI-проверки владелец сервиса подключает модель
                    на сервере. Доступность провайдера проверяется при запросе.
                  </p>
                )}
              </section>
              <section className="settings-card">
                <h2>
                  <ShieldCheck size={21} />
                  Решения и приватность
                </h2>
                <p>
                  Черновики сохраняются на этом устройстве. Проверенные попытки
                  привязаны к аккаунту и хранятся на сервере. Их можно
                  экспортировать и удалить. В сеансе защиты зашифрованное фото
                  удаляется из очереди при передаче Mac. Для распознавания оно
                  отправляется в GigaChat.
                </p>
                <a href="/history" className="button secondary">
                  Открыть историю
                  <ArrowRight size={16} />
                </a>
              </section>
              <section className="settings-card">
                <h2>
                  <BookOpen size={21} />О проекте
                </h2>
                <p>
                  «Шаг» — первая версия тренажёра математики для
                  ML/DS-собеседований. В каталоге 24 авторские задачи. GigaChat
                  проверен на текстовых примерах и фотографиях. Следующий этап —
                  сравнение с оценками независимых проверяющих.
                </p>
                <a
                  href="/presentation.html"
                  target="_blank"
                  rel="noreferrer"
                  className="text-button"
                >
                  Презентация проекта
                  <ExternalLink size={15} />
                </a>
              </section>
            </>
          )}
          <footer className="page-footer">
            <span>
              шаг. <span>Каждое решение делает тебя сильнее.</span>
            </span>
            <a href="/method">
              Как устроена проверка
              <ArrowUpRight size={13} />
            </a>
          </footer>
        </main>
      </div>
    </div>
  );
}

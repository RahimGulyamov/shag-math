import type { Metadata } from "next";
import "./globals.css";
import "katex/dist/katex.min.css";
export const metadata: Metadata = {
  title: "Шаг — математика для ML",
  description:
    "Тренируй математическое мышление: задачи для ML/DS-собеседований, оценка рассуждений и понятная обратная связь.",
  icons: { icon: "/favicon.svg" },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}

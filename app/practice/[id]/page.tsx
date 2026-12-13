import Application from "../../application";
import { problems, publicProblem } from "../../../content/problems";
import { notFound } from "next/navigation";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!problems.some((p) => p.id === id)) notFound();
  return (
    <Application
      problems={problems.map(publicProblem)}
      view="practice"
      problemId={id}
    />
  );
}

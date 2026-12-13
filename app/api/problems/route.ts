import { problems, publicProblem } from "../../../content/problems";
import { json } from "../../../lib/http";
export async function GET() {
  return json({ problems: problems.map(publicProblem) });
}

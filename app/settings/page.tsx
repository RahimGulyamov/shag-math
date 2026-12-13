import Application from "../application";
import { problems, publicProblem } from "../../content/problems";
export default function Page() {
  return <Application problems={problems.map(publicProblem)} view="settings" />;
}

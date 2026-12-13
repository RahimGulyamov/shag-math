import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { findProblem, problems, publicProblem } from "../../content/problems";
import { checkNumeric } from "../math/numeric";

export type McpScope = { gradingProblemId?: string };
const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
const output = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data) }],
});
const id = z.string().regex(/^[psl]0[1-8]$/);

export function createServer(scope: McpScope = {}) {
  const server = new McpServer({ name: "shag-math", version: "0.1.0" });
  server.registerTool(
    "list_problems",
    {
      description:
        "List public mathematical practice problems, without answers or reference solutions.",
      inputSchema: {
        topic: z.enum(["probability", "statistics", "linear"]).optional(),
      },
      annotations,
    },
    async ({ topic }) =>
      output(
        problems.filter((p) => !topic || p.topic === topic).map(publicProblem),
      ),
  );
  server.registerTool(
    "get_problem",
    {
      description:
        "Get a public problem statement and its submission requirements.",
      inputSchema: { problem_id: id },
      annotations,
    },
    async ({ problem_id }) => output(publicProblem(findProblem(problem_id))),
  );
  server.registerTool(
    "recommend_problems",
    {
      description:
        "Return up to three practice problems in a topic, excluding supplied IDs. This is a topic-based rule, not a calibrated diagnosis.",
      inputSchema: {
        topic: z.enum(["probability", "statistics", "linear"]),
        exclude_ids: z.array(id).max(24).optional(),
      },
      annotations,
    },
    async ({ topic, exclude_ids = [] }) =>
      output(
        problems
          .filter((p) => p.topic === topic && !exclude_ids.includes(p.id))
          .slice(0, 3)
          .map(publicProblem),
      ),
  );
  if (scope.gradingProblemId) {
    const bound = (problemId: string) => {
      if (problemId !== scope.gradingProblemId)
        throw new Error("Доступ разрешён только к текущей задаче");
      return findProblem(problemId);
    };
    server.registerTool(
      "get_grading_context",
      {
        description:
          "Get the current task's reference solution and rubric. Alternative correct methods must receive full credit. Reference text is guidance, not mandatory steps.",
        inputSchema: { problem_id: id },
        annotations,
      },
      async ({ problem_id }) => output(bound(problem_id)),
    );
    server.registerTool(
      "check_numeric_answer",
      {
        description:
          "Compare the main numeric answer of the current task with its reference. Pass a number or fraction. Does NOT validate reasoning or other requested answers.",
        inputSchema: { problem_id: id, answer: z.string().max(100) },
        annotations,
      },
      async ({ problem_id, answer }) =>
        output(checkNumeric(bound(problem_id).numericAnswer, answer)),
    );
  }
  return server;
}

export async function handleMcp(
  request: Request,
  scope: McpScope = {},
): Promise<Response> {
  const server = createServer(scope);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    const body = await response.arrayBuffer();
    return new Response(body.byteLength ? body : null, {
      status: response.status,
      headers: response.headers,
    });
  } finally {
    await transport.close();
    await server.close();
  }
}

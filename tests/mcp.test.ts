import { describe, it, expect } from "vitest";
import { withMcp } from "../lib/mcp/client";
describe("MCP protocol and request isolation", () => {
  it("initializes, lists tools and calls public tools through SDK HTTP", async () => {
    await withMcp({}, async ({ client, call }) => {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual([
        "list_problems",
        "get_problem",
        "recommend_problems",
      ]);
      const tasks = (await call("list_problems", {
        topic: "linear",
      })) as unknown[];
      expect(tasks).toHaveLength(8);
      const p = await call("get_problem", { problem_id: "p01" });
      expect(p).not.toHaveProperty("solution");
    });
  });
  it("does not expose private reference tools to public clients", async () => {
    await withMcp({}, async ({ call }) => {
      await expect(
        call("get_grading_context", { problem_id: "p01" }),
      ).rejects.toThrow();
    });
  });
  it("keeps concurrent grading scopes separate", async () => {
    const results = await Promise.all(
      ["p01", "p02"].map((problemId) =>
        withMcp({ gradingProblemId: problemId }, async ({ call }) => {
          const data = (await call("get_grading_context", {
            problem_id: problemId,
          })) as { id: string };
          await expect(
            call("get_grading_context", {
              problem_id: problemId === "p01" ? "p02" : "p01",
            }),
          ).rejects.toThrow();
          return data.id;
        }),
      ),
    );
    expect(results).toEqual(["p01", "p02"]);
  });
});

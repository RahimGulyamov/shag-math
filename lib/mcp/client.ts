import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { handleMcp, type McpScope } from "./server";
import type { Trace } from "../types";

export async function withMcp<T>(
  scope: McpScope,
  fn: (context: {
    client: Client;
    trace: Trace[];
    call: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  }) => Promise<T>,
): Promise<T> {
  const client = new Client(
    { name: "shag-grader", version: "0.1.0" },
    { capabilities: {} },
  );
  const transport = new StreamableHTTPClientTransport(
    new URL("https://request-local.invalid/mcp"),
    {
      fetch: async (input, init) => handleMcp(new Request(input, init), scope),
    },
  );
  const trace: Trace[] = [];
  try {
    await client.connect(transport);
    const call = async (name: string, args: Record<string, unknown>) => {
      const start = Date.now();
      const result = await client.callTool({ name, arguments: args });
      trace.push({ name, durationMs: Date.now() - start, ok: !result.isError });
      const text = (result.content as { type: string; text?: string }[])
        .filter((x) => x.type === "text")
        .map((x) => x.text)
        .join("\n");
      if (result.isError) throw new Error("MCP отклонил запрос инструмента");
      return JSON.parse(text);
    };
    return await fn({ client, trace, call });
  } finally {
    await client.close();
  }
}

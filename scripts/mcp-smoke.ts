import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const origin = process.argv[2] ?? "http://127.0.0.1:5175";
const client = new Client(
  { name: "shag-http-smoke", version: "0.1.0" },
  { capabilities: {} },
);
try {
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/mcp", origin)),
  );
  const { tools } = await client.listTools();
  const result = await client.callTool({
    name: "list_problems",
    arguments: { topic: "probability" },
  });
  if (result.isError) throw new Error("MCP tool error");
  const text = (result.content as { type: string; text?: string }[]).find(
    (c) => c.type === "text",
  )?.text;
  const count = JSON.parse(text ?? "[]").length;
  if (count !== 8) throw new Error("Expected 8 probability tasks");
  console.log(
    JSON.stringify({
      transport: "Streamable HTTP",
      initialize: true,
      tools: tools.map((t) => t.name),
      probabilityProblems: count,
    }),
  );
} finally {
  await client.close();
}

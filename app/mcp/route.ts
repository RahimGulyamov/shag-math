import { handleMcp } from "../../lib/mcp/server";
export async function POST(request: Request) {
  // Site protocol discovery; SDK initialize remains available to ordinary clients.
  try {
    const message = (await request.clone().json()) as {
      method?: string;
      id?: unknown;
    };
    if (message.method === "server/discover")
      return Response.json({
        jsonrpc: "2.0",
        id: message.id ?? null,
        result: {
          supportedVersions: ["2026-07-28"],
          capabilities: { tools: {} },
        },
      });
  } catch {
    /* The SDK returns the protocol parse error. */
  }
  return handleMcp(request);
}
export async function GET(request: Request) {
  return handleMcp(request);
}
export async function DELETE(request: Request) {
  return handleMcp(request);
}

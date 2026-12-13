import { env } from "cloudflare:workers";
import { z } from "zod";
import { connectGigaChat } from "../../../lib/grading/credentials";
import { checkGigaNetwork } from "../../../lib/grading/gigachat";
import {
  json,
  guarded,
  sameOrigin,
  requireOwner,
  readJson,
} from "../../../lib/http";

export async function GET(request: Request) {
  return guarded(async () => {
    requireOwner(request);
    return json(await checkGigaNetwork());
  });
}

export async function POST(request: Request) {
  return guarded(async () => {
    sameOrigin(request);
    const owner = requireOwner(request);
    const input = z
      .object({ authorizationKey: z.string().min(1).max(2048) })
      .strict()
      .parse(await readJson(request, 4096));
    return json(
      await connectGigaChat(
        env as unknown as Record<string, unknown> & { DB?: D1Database },
        owner,
        input.authorizationKey,
      ),
    );
  });
}
export async function DELETE(request: Request) {
  return guarded(async () => {
    sameOrigin(request);
    const owner = requireOwner(request);
    if (env.DB)
      await env.DB.prepare("DELETE FROM provider_credentials WHERE owner = ?")
        .bind(owner)
        .run();
    return json({ disconnected: true });
  });
}

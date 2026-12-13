import { env } from "cloudflare:workers";
import { z } from "zod";
import {
  guarded,
  json,
  readJson,
  requireOwner,
  sameOrigin,
} from "../../../../lib/http";
import { joinSession } from "../../../../lib/defense/session";
import { ServiceError } from "../../../../lib/grading/protocol";

export async function POST(request: Request) {
  return guarded(async () => {
    sameOrigin(request);
    const owner = requireOwner(request);
    const { code } = z
      .object({
        code: z
          .string()
          .trim()
          .regex(/^[a-f0-9]{32}$/),
      })
      .parse(await readJson(request, 256));
    if (!env.DB || !env.DEFENSE_RUNNER_HASH)
      throw new ServiceError(503, "Режим защиты недоступен.");
    await joinSession(env.DB, owner, code);
    return json({ joined: true });
  });
}

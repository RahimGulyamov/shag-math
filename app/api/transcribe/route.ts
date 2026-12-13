import { env } from "cloudflare:workers";
import { activeSession, enqueue } from "../../../lib/defense/session";
import { z } from "zod";
import { transcribe, validateImage } from "../../../lib/grading/transcription";
import { ServiceError } from "../../../lib/grading/provider";
import { runtimeConfig } from "../../../lib/grading/credentials";
import {
  json,
  guarded,
  requireOwner,
  sameOrigin,
  readJson,
} from "../../../lib/http";
export async function POST(request: Request) {
  return guarded(async () => {
    sameOrigin(request);
    const owner = requireOwner(request);
    const { image } = z
      .object({ image: z.string().max(7_000_000) })
      .strict()
      .parse(await readJson(request, 7_001_000));
    const defense =
      env.DEFENSE_RUNNER_HASH && env.DB
        ? await activeSession(env.DB, owner)
        : null;
    if (defense && env.DB) {
      validateImage(image);
      return json(await enqueue(env.DB, defense, "transcribe", { image }), 202);
    }
    const config = await runtimeConfig(
      env as unknown as Record<string, unknown> & { DB?: D1Database },
      owner,
    );
    if (!config)
      throw new ServiceError(
        503,
        "Распознавание фотографий пока не подключено.",
      );
    return json(await transcribe(image, config));
  });
}

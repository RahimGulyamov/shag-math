import { env } from "cloudflare:workers";
import { activeSession } from "../../../lib/defense/session";
import { json, guarded } from "../../../lib/http";
import {
  runtimeConfig,
  credentialSetupAvailable,
} from "../../../lib/grading/credentials";
export async function GET(request: Request) {
  return guarded(async () => {
    const runtime = env as unknown as Record<string, unknown> & {
      DB?: D1Database;
    };
    const config = await runtimeConfig(
      runtime,
      request.headers.get("oai-authenticated-user-id"),
    );
    const owner = request.headers.get("oai-authenticated-user-id");
    const defense = !!(
      env.DEFENSE_RUNNER_HASH &&
      env.DB &&
      owner &&
      (await activeSession(env.DB, owner))
    );
    return json({
      defense,
      defenseAvailable: !!env.DEFENSE_RUNNER_HASH,
      configured: defense || !!config,
      visionConfigured: defense || !!config?.visionModel,
      signedIn: !!request.headers.get("oai-authenticated-user-id"),
      storage: !!env.DB,
      model: defense ? "GigaChat · сеанс защиты" : (config?.model ?? null),
      provider: env.LLM_PROVIDER ?? "openai",
      setupAvailable: credentialSetupAvailable(runtime),
    });
  });
}

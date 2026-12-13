import { env } from "cloudflare:workers";
import { json, guarded, requireOwner, sameOrigin } from "../../../lib/http";
import { ServiceError } from "../../../lib/grading/provider";
import {
  listAttempts,
  deleteAttempts,
  getProgress,
} from "../../../lib/storage";
export async function GET(request: Request) {
  return guarded(async () => {
    const owner = requireOwner(request);
    if (!env.DB) throw new ServiceError(503, "История временно недоступна.");
    const [attempts, progress] = await Promise.all([
      listAttempts(env.DB, owner),
      getProgress(env.DB, owner),
    ]);
    return json({ attempts, progress });
  });
}
export async function DELETE(request: Request) {
  return guarded(async () => {
    sameOrigin(request);
    const owner = requireOwner(request);
    if (!env.DB) throw new ServiceError(503, "История временно недоступна.");
    await deleteAttempts(env.DB, owner);
    return json({ ok: true });
  });
}

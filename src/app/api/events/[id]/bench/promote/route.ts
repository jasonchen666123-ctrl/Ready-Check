import { authedRoute, body } from "@/server/http";
import { promoteNextFromBench } from "@/server/signups";
import type { Role } from "@/lib/constants";

export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) => {
  const b = await body<{ role?: Role }>(req);
  return promoteNextFromBench(pool, session.id, params.id, b.role || undefined);
});

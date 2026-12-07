import { authedRoute, body } from "@/server/http";
import { cancelEvent } from "@/server/events";

export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) => {
  const b = await body<{ reason?: string }>(req);
  return cancelEvent(pool, session.id, params.id, String(b.reason ?? ""));
});

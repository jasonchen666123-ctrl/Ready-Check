import { authedRoute, body } from "@/server/http";
import { reportEvent } from "@/server/events";

export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) => {
  const b = await body<{ reason?: string }>(req);
  return reportEvent(pool, session.id, params.id, String(b.reason ?? ""));
});

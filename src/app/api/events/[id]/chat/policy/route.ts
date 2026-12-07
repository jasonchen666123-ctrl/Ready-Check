import { authedRoute, body } from "@/server/http";
import { setChatPolicy } from "@/server/chat";

export const PUT = authedRoute<{ id: string }>(async ({ req, params, pool, session }) => {
  const b = await body<{ policy?: string }>(req);
  return setChatPolicy(pool, session, params.id, b.policy);
});

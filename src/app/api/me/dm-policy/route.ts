import { authedRoute, body } from "@/server/http";
import { getDmPolicy, setDmPolicy } from "@/server/dm";

export const GET = authedRoute(({ pool, session }) => getDmPolicy(pool, session.id));
export const PUT = authedRoute(async ({ req, pool, session }) => {
  const b = await body<{ dm_policy?: string }>(req);
  return setDmPolicy(pool, session.id, b.dm_policy);
});

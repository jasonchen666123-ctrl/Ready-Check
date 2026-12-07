import { authedRoute, body } from "@/server/http";
import { upsertTag } from "@/server/reputation";

export const PATCH = authedRoute<{ id: string }>(async ({ req, pool, params, session }) =>
  upsertTag(pool, { id: session.id, isAdmin: session.isAdmin }, await body(req), params.id),
);

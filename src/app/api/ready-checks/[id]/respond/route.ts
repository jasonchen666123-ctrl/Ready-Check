import { authedRoute, body } from "@/server/http";
import { respondReadyCheck } from "@/server/ready-check";

export const POST = authedRoute<{ id: string }>(async ({ req, params, pool, session }) =>
  respondReadyCheck(pool, session.id, params.id, await body(req)),
);

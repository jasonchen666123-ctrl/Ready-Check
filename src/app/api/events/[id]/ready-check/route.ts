import { authedRoute, body } from "@/server/http";
import { getReadyCheck, startReadyCheck } from "@/server/ready-check";

export const GET = authedRoute<{ id: string }>(({ params, pool, session }) => getReadyCheck(pool, session.id, params.id));
export const POST = authedRoute<{ id: string }>(async ({ req, params, pool, session }) =>
  startReadyCheck(pool, session.id, params.id, await body(req).catch(() => ({}))),
);

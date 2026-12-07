import { authedRoute, body } from "@/server/http";
import { reviewSignup } from "@/server/signups";

/** 团长：{ action: accept | bench | reject, reason? } */
export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) => {
  const b = await body<{ action: "accept" | "bench" | "reject"; reason?: string }>(req);
  return reviewSignup(pool, session.id, params.id, b.action, { reason: b.reason });
});

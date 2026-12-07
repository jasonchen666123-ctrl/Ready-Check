import { authedRoute, body } from "@/server/http";
import { moderateReview } from "@/server/reputation";

/** { action: "invalidate" | "restore" | "keep", note } */
export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) =>
  moderateReview(pool, { id: session.id, isAdmin: session.isAdmin }, params.id, await body(req)),
);

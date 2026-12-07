import { authedRoute, body } from "@/server/http";
import { reportReview } from "@/server/reputation";

/** { kind: "report" | "appeal", reason } */
export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) =>
  reportReview(pool, session.id, params.id, await body(req)),
);

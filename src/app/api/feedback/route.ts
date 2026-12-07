import { authedRoute, body } from "@/server/http";
import { submitFeedback } from "@/server/feedback";

export const POST = authedRoute(async ({ req, pool, session }) => submitFeedback(pool, session.id, await body(req)));

import { authedRoute } from "@/server/http";
import { moderationQueue } from "@/server/reputation";

export const GET = authedRoute(({ pool, session }) => moderationQueue(pool, { isAdmin: session.isAdmin }));

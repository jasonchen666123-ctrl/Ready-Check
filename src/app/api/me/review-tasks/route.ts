import { authedRoute } from "@/server/http";
import { listReviewTasks } from "@/server/reputation";

export const GET = authedRoute(({ pool, session }) => listReviewTasks(pool, session.id));

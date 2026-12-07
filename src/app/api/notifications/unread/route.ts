import { authedRoute } from "@/server/http";
import { unreadCounts } from "@/server/notifications";

export const GET = authedRoute(({ pool, session }) => unreadCounts(pool, session.id));

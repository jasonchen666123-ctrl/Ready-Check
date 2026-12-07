import { authedRoute } from "@/server/http";
import { listLeaderEvents } from "@/server/events";

export const GET = authedRoute(({ pool, session }) => listLeaderEvents(pool, session.id));

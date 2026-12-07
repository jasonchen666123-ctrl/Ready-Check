import { authedRoute } from "@/server/http";
import { listMySignups } from "@/server/signups";

export const GET = authedRoute(({ pool, session }) => listMySignups(pool, session.id));

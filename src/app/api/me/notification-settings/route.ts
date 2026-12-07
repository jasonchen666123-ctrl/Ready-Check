import { authedRoute, body } from "@/server/http";
import { getNotifySettings, updateNotifySettings } from "@/server/notifications";

export const GET = authedRoute(({ pool, session }) => getNotifySettings(pool, session.id));
export const PUT = authedRoute(async ({ req, pool, session }) => updateNotifySettings(pool, session.id, await body(req)));

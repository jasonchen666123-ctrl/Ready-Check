import { authedRoute, body } from "@/server/http";
import { getPrivacy, setPrivacy } from "@/server/reputation";

export const GET = authedRoute(({ pool, session }) => getPrivacy(pool, session.id));
export const PUT = authedRoute(async ({ req, pool, session }) => setPrivacy(pool, session.id, await body(req)));

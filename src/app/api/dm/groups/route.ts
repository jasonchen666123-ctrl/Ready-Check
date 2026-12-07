import { authedRoute, body } from "@/server/http";
import { createGroup } from "@/server/dm";

/** 建群：{ title, member_ids } */
export const POST = authedRoute(async ({ req, pool, session }) => createGroup(pool, session.id, await body(req)));

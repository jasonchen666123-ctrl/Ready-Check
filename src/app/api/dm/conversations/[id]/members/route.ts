import { authedRoute, body } from "@/server/http";
import { addMembers } from "@/server/dm";

/** 拉人：{ user_ids: [] } */
export const POST = authedRoute<{ id: string }>(async ({ req, params, pool, session }) => addMembers(pool, session.id, params.id, await body(req)));

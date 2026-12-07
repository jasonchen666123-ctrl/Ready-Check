import { authedRoute } from "@/server/http";
import { leaveGroup } from "@/server/dm";

export const POST = authedRoute<{ id: string }>(({ params, pool, session }) => leaveGroup(pool, session.id, params.id));

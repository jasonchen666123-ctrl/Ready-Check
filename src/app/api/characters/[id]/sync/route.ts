import { authedRoute } from "@/server/http";
import { resyncCharacter } from "@/server/characters";

/** 用暴雪的最新资料刷新这个角色 */
export const POST = authedRoute<{ id: string }>(({ pool, params, session }) => resyncCharacter(pool, session.id, session.regionId, params.id));

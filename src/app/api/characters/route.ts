import { authedRoute, body } from "@/server/http";
import { createCharacter, listCharacters } from "@/server/characters";

/** 当前大区下的角色 */
export const GET = authedRoute(({ pool, session }) => listCharacters(pool, session.id, session.regionId));
/** 添加角色：大区自动使用账号当前大区 */
export const POST = authedRoute(async ({ req, pool, session }) => createCharacter(pool, session.id, session.regionId, await body(req)));

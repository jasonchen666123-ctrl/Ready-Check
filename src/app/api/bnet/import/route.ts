import { authedRoute, body } from "@/server/http";
import { importFromBnet } from "@/server/characters";

/** 从自己战网账号的角色列表一键添加角色（自动认证） */
export const POST = authedRoute(async ({ req, session, pool }) => importFromBnet(pool, session.id, session.regionId, await body(req)));

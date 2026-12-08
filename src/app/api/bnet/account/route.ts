import { authedRoute } from "@/server/http";
import { bnetAccountStatus, unlinkBnetAccount } from "@/server/bnet-account";

/** 暴雪账号绑定状态和这个大区战网账号里的角色 */
export const GET = authedRoute(async ({ session, pool }) => bnetAccountStatus(pool, session.id, session.regionId));
/** 解除绑定（所有角色变回未认证） */
export const DELETE = authedRoute(async ({ session, pool }) => unlinkBnetAccount(pool, session.id));

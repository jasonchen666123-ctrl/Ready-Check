import { publicRoute } from "@/server/http";
import { getPlayerReputation } from "@/server/reputation";

/** 玩家信用主页（按隐私设置裁剪；不含评价者身份） */
export const GET = publicRoute<{ id: string }>(({ pool, params, session }) =>
  getPlayerReputation(pool, session ? { id: session.id, isAdmin: session.isAdmin } : null, params.id),
);

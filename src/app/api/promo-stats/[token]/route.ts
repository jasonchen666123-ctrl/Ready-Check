import { publicRoute } from "@/server/http";
import { promoStatsByToken } from "@/server/promo";

/** 推广员自己的数据（凭链接里的随机令牌，只有数字） */
export const GET = publicRoute<{ token: string }>(({ params, pool }) => promoStatsByToken(pool, params.token));

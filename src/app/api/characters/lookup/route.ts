import { authedRoute, body } from "@/server/http";
import { previewBlizzard } from "@/server/characters";

/** 按名字和姓氏从暴雪读取角色资料（只读，不保存） */
export const POST = authedRoute(async ({ req, session }) => previewBlizzard(session.regionId, await body(req)));

import { authedRoute, body } from "@/server/http";
import { removeMember, setAdmin } from "@/server/dm";

export const DELETE = authedRoute<{ id: string; userId: string }>(({ params, pool, session }) => removeMember(pool, session.id, params.id, params.userId));
/** 设 / 取消管理员：{ admin: true|false } */
export const PATCH = authedRoute<{ id: string; userId: string }>(async ({ req, params, pool, session }) => {
  const b = await body<{ admin?: boolean }>(req);
  return setAdmin(pool, session.id, params.id, params.userId, b.admin === true);
});

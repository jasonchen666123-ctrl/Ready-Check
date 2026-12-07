import { authedRoute, body } from "@/server/http";
import { AppError } from "@/server/errors";
import { handleFeedback } from "@/server/feedback";

export const PATCH = authedRoute<{ id: string }>(async ({ req, params, pool, session }) => {
  if (!session.isAdmin) throw new AppError("FORBIDDEN", "需要管理员权限");
  return handleFeedback(pool, params.id, await body(req));
});

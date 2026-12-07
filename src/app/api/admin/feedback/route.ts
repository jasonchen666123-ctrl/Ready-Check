import { authedRoute } from "@/server/http";
import { AppError } from "@/server/errors";
import { listFeedback } from "@/server/feedback";

export const GET = authedRoute(({ req, pool, session }) => {
  if (!session.isAdmin) throw new AppError("FORBIDDEN", "需要管理员权限");
  return listFeedback(pool, new URL(req.url).searchParams.get("status") ?? "open");
});

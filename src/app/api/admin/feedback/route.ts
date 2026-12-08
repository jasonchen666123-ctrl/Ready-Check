import { authedRoute } from "@/server/http";
import { AppError } from "@/server/errors";
import { listFeedback } from "@/server/feedback";
import { tt } from "@/lib/i18n";

export const GET = authedRoute(({ req, pool, session }) => {
  if (!session.isAdmin) throw new AppError("FORBIDDEN", tt("需要管理员权限"));
  return listFeedback(pool, new URL(req.url).searchParams.get("status") ?? "open");
});

import { authedRoute } from "@/server/http";
import { AppError } from "@/server/errors";
import { deleteNotifications, getNotification } from "@/server/notifications";
import { tt } from "@/lib/i18n";

export const GET = authedRoute<{ id: string }>(async ({ req, params, pool, session }) => {
  const loc = new URL(req.url).searchParams.get("locale");
  const n = await getNotification(pool, session.id, params.id, loc === "en" ? "en" : loc === "zh-CN" ? "zh-CN" : undefined);
  if (!n) throw new AppError("NOT_FOUND", tt("消息不存在"));
  return n;
});

export const DELETE = authedRoute<{ id: string }>(({ params, pool, session }) => deleteNotifications(pool, session.id, [params.id]));

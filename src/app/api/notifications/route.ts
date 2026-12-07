import { authedRoute, body } from "@/server/http";
import { deleteNotifications, listNotifications } from "@/server/notifications";

/** 分页列表：?category=all|raid|application|ready_check|reputation|system&unread=1&cursor=&limit=&locale=zh-CN|en */
export const GET = authedRoute(({ req, pool, session }) =>
  listNotifications(pool, session.id, Object.fromEntries(new URL(req.url).searchParams)),
);

/** 批量删除自己的通知记录（软删除，不影响团队数据）：{ ids: [] } */
export const DELETE = authedRoute(async ({ req, pool, session }) => {
  const b = await body<{ ids?: string[] }>(req);
  return deleteNotifications(pool, session.id, Array.isArray(b.ids) ? b.ids : []);
});

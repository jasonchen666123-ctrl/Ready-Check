import { publicRoute } from "@/server/http";
import { unreadCount } from "@/server/notifications";

/** 当前会话（邮箱只返回给本人） */
export const GET = publicRoute(async ({ pool, session }) => {
  if (!session) return { session: null };
  return { session, unread: await unreadCount(pool, session.id) };
});

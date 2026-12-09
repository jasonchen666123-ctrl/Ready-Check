import { getSession } from "@/server/auth";
import { NOTIFY_LOCALES, type NotifyLocale } from "@/lib/notify-templates";
import { getPool } from "@/server/db";
import { getNotification, unreadCounts } from "@/server/notifications";
import { subscribe } from "@/server/realtime";
import { getMessage } from "@/server/dm";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Server-Sent Events：新消息、未读数变化（其他设备已读/删除）、就绪确认进度。
 * 只推送当前登录用户自己的数据；断线后浏览器会自动重连，客户端另有轮询兜底。
 */
export async function GET(req: Request) {
  const session = await getSession().catch(() => null);
  if (!session) return new Response("unauthorized", { status: 401 });
  const pool = getPool();
  const raw = new URL(req.url).searchParams.get("locale") ?? "";
  const loc: NotifyLocale = (NOTIFY_LOCALES as string[]).includes(raw) ? (raw as NotifyLocale) : "zh-CN";
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    async start(ctrl) {
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try { ctrl.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); } catch { closed = true; }
      };
      ctrl.enqueue(enc.encode("retry: 5000\n\n"));
      send("unread", await unreadCounts(pool, session.id));
      const off = await subscribe(session.id, async (m) => {
        try {
          if (m.t === "new" && m.id) {
            const item = await getNotification(pool, session.id, m.id, loc);
            if (item) send("notification", { item, unread: await unreadCounts(pool, session.id) });
          } else if (m.t === "sync") send("unread", await unreadCounts(pool, session.id));
          else if (m.t === "ready_check") send("ready_check", { event_id: m.event_id, check_id: m.check_id });
          else if (m.t === "dm") {
            // 私聊 / 群聊：推送新消息（只推给仍在会话里的成员；getMessage 会再校验一次）
            const msg = m.message_id ? await getMessage(pool, session.id, m.message_id) : null;
            send("dm", { conversation_id: m.conversation_id, message: msg, deleted: !!m.deleted, removed: !!m.removed, message_id: m.message_id });
          } else if (m.t === "dm_read") send("dm_read", { conversation_id: m.conversation_id });
        } catch { /* 单条失败不影响连接 */ }
      }).catch(() => () => {});
      const hb = setInterval(() => { try { ctrl.enqueue(enc.encode(": ping\n\n")); } catch { closed = true; } }, 25_000);
      cleanup = () => { closed = true; off(); clearInterval(hb); try { ctrl.close(); } catch {} };
      req.signal.addEventListener("abort", () => cleanup());
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  });
}

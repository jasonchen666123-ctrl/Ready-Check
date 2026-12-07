import { getSession } from "@/server/auth";
import { getPool } from "@/server/db";
import { getChatMessage, listChat } from "@/server/chat";
import { subscribe } from "@/server/realtime";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 团聊天实时流（SSE）：新消息、删除 / 置顶、权限变化。先校验能看到这个团。 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const session = await getSession().catch(() => null);
  const pool = getPool();
  try { await listChat(pool, id, session, { limit: 1 }); } catch { return new Response("not found", { status: 404 }); }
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
      const off = await subscribe(`ev:${id}`, async (m) => {
        try {
          if ((m.t as string) === "chat" && m.id) { const msg = await getChatMessage(pool, m.id, session); if (msg) send("message", msg); }
          else if ((m.t as string) === "chat_update" && m.id) { const msg = await getChatMessage(pool, m.id, session); if (msg) send("update", msg); }
          else if ((m.t as string) === "chat_policy") send("policy", {});
        } catch { /* 忽略 */ }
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

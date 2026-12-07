import "server-only";
import { EventEmitter } from "node:events";
import { Client } from "pg";

/**
 * 实时消息：PostgreSQL LISTEN/NOTIFY → 进程内分发 → SSE。
 * 通知写入时在同一事务里 pg_notify，事务提交后所有实例都会收到，因此多设备、多实例的未读数和已读状态保持一致。
 */
type Msg = { u: string; t: "new" | "sync" | "ready_check" | "chat" | "chat_update" | "chat_policy" | "dm" | "dm_read"; conversation_id?: string; message_id?: string; deleted?: boolean; removed?: boolean; id?: string; event_id?: string; check_id?: string };
const g = globalThis as unknown as { __rcHub?: { em: EventEmitter; client: Client | null; connecting: Promise<void> | null } };

function hub() {
  if (!g.__rcHub) {
    const em = new EventEmitter();
    em.setMaxListeners(0);
    g.__rcHub = { em, client: null, connecting: null };
  }
  return g.__rcHub;
}

async function connect() {
  const h = hub();
  if (h.client || h.connecting) return h.connecting ?? undefined;
  h.connecting = (async () => {
    const client = new Client({
      connectionString: process.env.DATABASE_LISTEN_URL || process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
    });
    client.on("notification", (m) => {
      try {
        const p = JSON.parse(m.payload ?? "{}") as Msg;
        if (p.u) h.em.emit(p.u, p);
      } catch { /* 忽略格式错误的消息 */ }
    });
    const retry = () => { h.client = null; h.connecting = null; setTimeout(() => { if (h.em.eventNames().length) connect().catch(() => {}); }, 3000); };
    client.on("error", () => { client.end().catch(() => {}); retry(); });
    client.on("end", retry);
    await client.connect();
    await client.query("listen rc_notify");
    h.client = client;
    h.connecting = null;
  })().catch((e) => { h.connecting = null; throw e; });
  return h.connecting;
}

export async function subscribe(userId: string, fn: (m: Msg) => void) {
  const h = hub();
  h.em.on(userId, fn);
  await connect();
  return () => h.em.off(userId, fn);
}

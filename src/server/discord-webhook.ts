import type { Pool } from "pg";
import { formatRosterForDiscord } from "@/lib/discord";
import { tt } from "@/lib/i18n";
import { loadDictionary } from "./dictionary";
import { getPublicRoster } from "./roster";

/** 只接受 Discord 官方的 Webhook 地址（防止被拿来往别的地方发请求） */
const WEBHOOK_RE = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/(\d{15,25})\/([A-Za-z0-9_-]{40,120})$/;

export function normalizeWebhook(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const m = s.match(WEBHOOK_RE);
  return m ? `https://discord.com/api/webhooks/${m[1]}/${m[2]}` : "";
}

/** Discord 一条消息最多 2000 字，按行切成几条 */
function chunks(text: string, max = 1900) {
  const out: string[] = [];
  let cur = "";
  for (const line of text.split("\n")) {
    const l = line.length > max ? line.slice(0, max) : line;
    if (cur && cur.length + 1 + l.length > max) { out.push(cur); cur = ""; }
    cur = cur ? `${cur}\n${l}` : l;
  }
  if (cur) out.push(cur);
  return out;
}

export async function sendToWebhook(url: string, text: string): Promise<{ ok: boolean; error?: string }> {
  for (const content of chunks(text)) {
    try {
      const r = await fetch(`${url}?wait=true`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content, username: "Ready Check", allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(8000),
        redirect: "error",
      });
      if (!r.ok) {
        const msg = r.status === 404 || r.status === 401 ? tt("Webhook 地址已失效，请在 Discord 里重新生成") : `HTTP ${r.status}`;
        return { ok: false, error: msg };
      }
    } catch {
      return { ok: false, error: tt("连不上 Discord，请稍后再试") };
    }
  }
  return { ok: true };
}

/** 把最新发布的名单发到这个团设置的 Discord 频道。没设置就什么也不做 */
export async function postRosterToDiscord(pool: Pool, eventId: string, origin: string) {
  const { rows } = await pool.query("select * from events where id = $1", [eventId]);
  const ev = rows[0];
  if (!ev?.discord_webhook) return null;
  const roster = await getPublicRoster(pool, eventId);
  if (!roster) return null;
  const dict = await loadDictionary(pool);
  const text = formatRosterForDiscord(ev, roster, dict, `${origin}/raids/${eventId}`);
  const r = await sendToWebhook(ev.discord_webhook, text);
  await pool.query(
    "update events set discord_posted_at = case when $2 then now() else discord_posted_at end, discord_error = $3 where id = $1",
    [eventId, r.ok, r.ok ? null : r.error],
  );
  return r;
}

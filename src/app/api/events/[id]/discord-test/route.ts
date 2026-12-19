import { authedRoute, body } from "@/server/http";
import { AppError } from "@/server/errors";
import { isUuid } from "@/server/guards";
import { normalizeWebhook, sendToWebhook } from "@/server/discord-webhook";
import { tt } from "@/lib/i18n";

/** 团长测试 Discord Webhook：往填的地址发一条测试消息（不保存） */
export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) => {
  if (!isUuid(params.id)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows } = await pool.query("select leader_id, title, discord_webhook from events where id = $1", [params.id]);
  if (!rows[0]) throw new AppError("NOT_FOUND", tt("活动不存在"));
  if (rows[0].leader_id !== session.id) throw new AppError("FORBIDDEN", tt("只有该活动的团长可以操作"));
  const b = await body<{ url?: string }>(req);
  const url = normalizeWebhook(b.url ?? rows[0].discord_webhook);
  if (!url) throw new AppError("VALIDATION", tt("Discord Webhook 地址格式不对，应为 https://discord.com/api/webhooks/…"));
  const r = await sendToWebhook(url, tt("✅ Ready Check 已连上这个频道。「{0}」发布名单时会自动发到这里。", rows[0].title));
  if (!r.ok) throw new AppError("VALIDATION", r.error ?? tt("连不上 Discord，请稍后再试"));
  return { ok: true };
});

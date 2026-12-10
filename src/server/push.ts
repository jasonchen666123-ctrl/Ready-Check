import type { Pool } from "pg";
import webpush from "web-push";
import { z } from "zod";
import { withTx, type Queryable } from "./db";
import { AppError } from "./errors";
import { getNotifySettings } from "./notifications";
import { renderNotification } from "@/lib/notify-templates";
import { tt } from "@/lib/i18n";
import { apnsConfigured, apnsSend } from "./apns";

/**
 * 系统推送（Push）。
 * - Web Push / PWA：配置 VAPID_PUBLIC_KEY、VAPID_PRIVATE_KEY、VAPID_SUBJECT 后启用（iOS 16.4+ 需添加到主屏幕）
 * - iOS / Android 原生 App：项目目前没有原生客户端，接口已预留；这类订阅的投递会记为失败并写明原因，不会伪装成成功
 * 只有在设备授权并订阅之后才会有 push_subscriptions 记录，未授权的设备不会收到任何系统推送。
 */
export interface PushProvider {
  platform: "web" | "ios" | "android";
  configured(): boolean;
  send(sub: Record<string, any>, payload: PushPayload): Promise<void>;
}
export type PushPayload = { id: string; title: string; body: string; url: string; tag: string; priority: string };

export class PushSendError extends Error {
  constructor(message: string, public gone = false, public retry = true) { super(message); }
}

const vapid = () => ({
  publicKey: process.env.VAPID_PUBLIC_KEY ?? "",
  privateKey: process.env.VAPID_PRIVATE_KEY ?? "",
  subject: process.env.VAPID_SUBJECT ?? "mailto:admin@example.com",
});

const webProvider: PushProvider = {
  platform: "web",
  configured: () => !!(vapid().publicKey && vapid().privateKey),
  async send(sub, payload) {
    const v = vapid();
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
        { TTL: 3600, urgency: payload.priority === "urgent" ? "high" : "normal", vapidDetails: { subject: v.subject, publicKey: v.publicKey, privateKey: v.privateKey } },
      );
    } catch (e: any) {
      const code = e?.statusCode as number | undefined;
      if (code === 404 || code === 410) throw new PushSendError(tt("订阅已失效（{0}）", code), true, false);
      if (code && code >= 400 && code < 500 && code !== 429) throw new PushSendError(tt("推送被拒绝（{0}）", code), false, false);
      throw new PushSendError(e?.message ?? tt("推送失败"));
    }
  },
};

/** iOS App：苹果推送（APNs） */
const iosProvider: PushProvider = {
  platform: "ios",
  configured: apnsConfigured,
  async send(sub, payload) {
    let r;
    try {
      r = await apnsSend(sub.endpoint, {
        aps: { alert: { title: payload.title, body: payload.body }, sound: "default", "thread-id": payload.tag.slice(0, 64) },
        url: payload.url, id: payload.id,
      }, { collapseId: payload.tag, urgent: payload.priority !== "normal" });
    } catch (e) {
      throw new PushSendError((e as Error)?.message ?? tt("推送失败"));
    }
    if (r.status === 200) return;
    // 设备卸载了 App、或令牌不属于这个 App：停用这条订阅
    if (r.status === 410 || r.reason === "BadDeviceToken" || r.reason === "Unregistered" || r.reason === "DeviceTokenNotForTopic")
      throw new PushSendError(tt("订阅已失效（{0}）", r.reason ?? r.status), true, false);
    if (r.status === 429 || r.status >= 500) throw new PushSendError(`APNs ${r.status} ${r.reason ?? ""}`);
    throw new PushSendError(`APNs ${r.status} ${r.reason ?? ""}`, false, false);
  },
};

/** 安卓原生推送预留（安卓 App 用的是网页推送，不需要这个） */
const androidProvider: PushProvider = {
  platform: "android",
  configured: () => false,
  async send() { throw new PushSendError(tt("{0} 尚未接入", "FCM"), false, false); },
};

const PROVIDERS: Record<string, PushProvider> = { web: webProvider, ios: iosProvider, android: androidProvider };

export function pushConfig() {
  return {
    web: { available: webProvider.configured(), public_key: webProvider.configured() ? vapid().publicKey : null },
    ios: { available: iosProvider.configured() },
    android: { available: false, note: tt("原生 Android 推送尚未接入；Android 浏览器可直接使用 Web Push") },
  };
}

const subInput = z.object({
  platform: z.enum(["web", "ios", "android"]).default("web"),
  // 网页推送是 https 地址；iOS 是设备令牌（十六进制）
  endpoint: z.string().min(8).max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }).optional(),
  user_agent: z.string().max(300).default(""),
});

export async function saveSubscription(db: Queryable, userId: string, raw: unknown) {
  const s = subInput.parse(raw);
  if (s.platform === "web" && (!s.keys || !/^https:\/\//.test(s.endpoint))) throw new AppError("VALIDATION", tt("缺少订阅密钥"));
  if (s.platform === "ios" && !/^[0-9a-f]{64,200}$/i.test(s.endpoint)) throw new AppError("VALIDATION", tt("设备令牌无效"));
  if (!PROVIDERS[s.platform].configured())
    throw new AppError("INVALID_STATE", s.platform === "web" ? tt("服务器尚未配置 Web Push") : tt("原生推送尚未接入"));
  // 同一设备换了账号：订阅归属新账号
  const { rows } = await db.query(
    `insert into push_subscriptions (user_id, platform, endpoint, p256dh, auth, user_agent)
     values ($1,$2,$3,$4,$5,$6)
     on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
            user_agent = excluded.user_agent, disabled_at = null, failure_count = 0
     returning id`,
    [userId, s.platform, s.endpoint, s.keys?.p256dh ?? null, s.keys?.auth ?? null, s.user_agent],
  );
  return { id: rows[0].id as string };
}

export async function removeSubscription(db: Queryable, userId: string, endpoint: string) {
  await db.query("update push_subscriptions set disabled_at = now() where user_id = $1 and endpoint = $2", [userId, endpoint]);
  return { ok: true };
}

export async function listSubscriptions(db: Queryable, userId: string) {
  const { rows } = await db.query(
    `select id, platform, user_agent, created_at, last_success_at, failure_count from push_subscriptions
      where user_id = $1 and disabled_at is null order by created_at desc`,
    [userId],
  );
  return rows;
}

const MAX_ATTEMPTS = 5;

/** 投递待发送的推送；失败按 1、2、4、8 分钟退避重试，最多 5 次；订阅失效（404/410）则停用 */
export async function deliverPending(pool: Pool, opts: { providers?: Record<string, PushProvider> } = {}) {
  const providers = opts.providers ?? PROVIDERS;
  return withTx(pool, async (c) => {
    const { rows } = await c.query(
      `select d.id, d.attempts, d.notification_id, s.id sub_id, s.platform, s.endpoint, s.p256dh, s.auth,
              n.user_id, n.kind, n.params, n.title, n.body, n.action_url, n.priority, n.dedupe_key, n.deleted_at
         from notification_deliveries d
         join push_subscriptions s on s.id = d.subscription_id
         join notifications n on n.id = d.notification_id
        where d.status in ('pending','failed') and d.next_attempt_at <= now()
        order by d.next_attempt_at for update of d skip locked limit 100`,
    );
    const touched = new Set<string>();
    const settingsCache = new Map<string, Awaited<ReturnType<typeof getNotifySettings>>>();
    let sent = 0;
    for (const r of rows) {
      touched.add(r.notification_id);
      if (r.deleted_at) { await c.query("update notification_deliveries set status='gave_up', last_error='通知已删除' where id=$1", [r.id]); continue; }
      const p = providers[r.platform];
      let s = settingsCache.get(r.user_id);
      if (!s) { s = await getNotifySettings(c, r.user_id); settingsCache.set(r.user_id, s); }
      const text = renderNotification({ kind: r.kind, params: r.params, title: r.title, body: r.body }, s.locale, s.timezone);
      try {
        if (!p?.configured()) throw new PushSendError(r.platform === "web" ? tt("服务器尚未配置 Web Push") : tt("原生推送尚未接入"), false, false);
        await p.send(r, { id: r.notification_id, ...text, url: r.action_url || "/notifications", tag: r.dedupe_key ?? r.notification_id, priority: r.priority });
        await c.query("update notification_deliveries set status='sent', sent_at=now(), attempts=attempts+1, last_error='' where id=$1", [r.id]);
        await c.query("update push_subscriptions set last_success_at=now(), failure_count=0 where id=$1", [r.sub_id]);
        sent++;
      } catch (e) {
        const err = e instanceof PushSendError ? e : new PushSendError(String((e as Error)?.message ?? e));
        const attempts = r.attempts + 1;
        const giveUp = !err.retry || attempts >= MAX_ATTEMPTS;
        await c.query(
          `update notification_deliveries set status=$2, attempts=$3, last_error=$4,
                  next_attempt_at = now() + make_interval(mins => $5) where id=$1`,
          [r.id, giveUp ? "gave_up" : "failed", attempts, err.message.slice(0, 300), 2 ** (attempts - 1)],
        );
        await c.query(
          "update push_subscriptions set failure_count = failure_count + 1, disabled_at = case when $2 then now() else disabled_at end where id=$1",
          [r.sub_id, err.gone],
        );
      }
    }
    // 汇总到通知上：全部成功 sent，部分 partial，没有任何成功且不再重试 failed
    if (touched.size)
      await c.query(
        `update notifications n set delivery_status = x.st from (
           select notification_id,
                  case when bool_and(status='sent') then 'sent'
                       when bool_or(status in ('pending','failed')) then 'queued'
                       when bool_or(status='sent') then 'partial' else 'failed' end st
             from notification_deliveries where notification_id = any($1::uuid[]) group by notification_id) x
         where n.id = x.notification_id`,
        [[...touched]],
      );
    return { attempted: rows.length, sent };
  });
}

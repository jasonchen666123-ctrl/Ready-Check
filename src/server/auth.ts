import { cache } from "react";
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { getPool } from "./db";
import { AppError } from "./errors";
import { tr, tt } from "@/lib/i18n";
import { REF_COOKIE, normalizePromo } from "@/lib/promo";

export type Session = {
  id: string;
  displayName: string;
  emailVerified: boolean;
  isAdmin: boolean;
  /** 仅用于「我的」页面显示给本人，绝不写入公开接口 */
  email: string | null;
  /** 手机号（E.164），同样只显示给本人 */
  phone?: string | null;
  mode: "supabase" | "demo";
  /** 当前大区；首次注册未选时为 null */
  regionId: string | null;
};

export const DEMO_COOKIE = "rc_demo";

/** 演示身份（与 scripts/seed.ts 保持一致） */
export const DEMO_USERS = tr([
  { id: "00000000-0000-4000-8000-000000000001", displayName: "团长·凯丽丝", role: "团长", isAdmin: false },
  { id: "00000000-0000-4000-8000-000000000002", displayName: "玩家·米瑞尔", role: "玩家", isAdmin: false },
  { id: "00000000-0000-4000-8000-000000000003", displayName: "玩家·托尔根", role: "玩家", isAdmin: false },
  { id: "00000000-0000-4000-8000-000000000009", displayName: "管理员", role: "管理员", isAdmin: true },
  { id: "00000000-0000-4000-8000-000000000011", displayName: "团长·Garrok", role: "美服团长", isAdmin: false },
  { id: "00000000-0000-4000-8000-000000000012", displayName: "玩家·Ashe", role: "美服玩家", isAdmin: false },
  { id: "00000000-0000-4000-8000-000000000013", displayName: "新玩家（未选大区）", role: "新账号", isAdmin: false },
] as const);

export function authMode(): "supabase" | "demo" {
  const mode = process.env.AUTH_MODE ?? (process.env.NEXT_PUBLIC_SUPABASE_URL ? "supabase" : "demo");
  if (mode === "demo" && process.env.NODE_ENV === "production" && process.env.DEMO_AUTH_ALLOW_PRODUCTION !== "true") {
    throw new Error(tt("演示登录不能在生产环境启用（设置 Supabase 环境变量，或显式设置 DEMO_AUTH_ALLOW_PRODUCTION=true 仅用于本地验收）"));
  }
  return mode === "demo" ? "demo" : "supabase";
}

function demoSecret() {
  return process.env.DEMO_AUTH_SECRET || "ready-check-local-demo-secret";
}

export function signDemoToken(userId: string) {
  const sig = createHmac("sha256", demoSecret()).update(userId).digest("base64url");
  return `${userId}.${sig}`;
}

export function verifyDemoToken(token: string | undefined): string | null {
  if (!token) return null;
  const i = token.lastIndexOf(".");
  if (i < 0) return null;
  const uid = token.slice(0, i);
  const expected = Buffer.from(signDemoToken(uid));
  const got = Buffer.from(token);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  return uid;
}

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // 在 Server Component 中无法写 cookie；会话刷新由 middleware 负责
        }
      },
    },
  });
}

/** 首次登录建档：注册时选的大区（存在 user_metadata 里）必须是后台开放的大区才会写入；
 *  推广码（注册页填的或链接 ?ref= 带来的）必须是启用中的码才会记上 */
async function ensureProfile(id: string, displayName: string, regionId?: unknown, promo?: string | null) {
  const pool = getPool();
  // 绝大多数请求是老用户：先查，查不到才建档（少一次写库）
  const hit = await pool.query(
    "select display_name, is_admin, region_id, deleted_at, last_seen_at > now() - interval '1 hour' as fresh from profiles where id=$1",
    [id],
  );
  if (hit.rows[0]) {
    // 最近活跃时间：每小时最多写一次
    if (!hit.rows[0].fresh && !hit.rows[0].deleted_at) await pool.query("update profiles set last_seen_at = now() where id=$1", [id]).catch(() => {});
    return hit.rows[0] as { display_name: string; is_admin: boolean; region_id: string | null; deleted_at: Date | null };
  }
  await pool.query(
    `insert into profiles (id, display_name, region_id, referred_by_code, referred_at, last_seen_at)
     select $1, $2, (select r.id from regions r where r.id = $3 and r.active), c.code, case when c.code is not null then now() end, now()
       from (select 1) x left join promo_codes c on c.code = $4 and c.active
     on conflict (id) do nothing`,
    [id, displayName, typeof regionId === "string" ? regionId : null, promo ?? null],
  );
  const { rows } = await pool.query("select display_name, is_admin, region_id, deleted_at from profiles where id=$1", [id]);
  return rows[0] as { display_name: string; is_admin: boolean; region_id: string | null; deleted_at: Date | null };
}

/** 当前登录用户；未登录返回 null。手机和电脑可同时登录，各自持有独立会话。同一个请求里只查一次。 */
export const getSession = cache(async function getSession(): Promise<Session | null> {
  const mode = authMode();
  if (mode === "demo") {
    const store = await cookies();
    const uid = verifyDemoToken(store.get(DEMO_COOKIE)?.value);
    if (!uid) return null;
    const { rows } = await getPool().query("select display_name, is_admin, region_id from profiles where id=$1 and deleted_at is null", [uid]);
    if (!rows[0]) return null;
    await getPool().query("update profiles set last_seen_at = now() where id=$1 and (last_seen_at is null or last_seen_at < now() - interval '1 hour')", [uid]).catch(() => {});
    return { id: uid, displayName: rows[0].display_name, emailVerified: true, isAdmin: rows[0].is_admin, email: null, mode, regionId: rows[0].region_id };
  }
  const supabase = await supabaseServer();
  // getClaims 用 Supabase 公布的公钥在本地校验登录令牌，不用每次都请求 Supabase
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims as
    | { sub?: string; email?: string; phone?: string; user_metadata?: Record<string, unknown> }
    | undefined;
  if (!c?.sub) return null;
  const meta = c.user_metadata ?? {};
  const fallback =
    (typeof meta.display_name === "string" ? meta.display_name.trim() : "") ||
    (c.email ? c.email.split("@")[0] : c.phone ? tt("玩家{0}", c.phone.slice(-4)) : tt("玩家"));
  const promo = normalizePromo(meta.promo_code) ?? normalizePromo((await cookies()).get(REF_COOKIE)?.value);
  const p = await ensureProfile(c.sub, fallback.slice(0, 40), meta.region_id, promo);
  // 已注销的账号：登录令牌在过期前也不再认
  if (p.deleted_at) return null;
  return {
    id: c.sub,
    displayName: p.display_name,
    // 开了邮箱确认后，只有验证过邮箱或手机号的账号才能拿到登录令牌
    emailVerified: meta.email_verified !== false || meta.phone_verified === true,
    isAdmin: p.is_admin,
    email: c.email || null,
    phone: c.phone ? `+${c.phone.replace(/^\+/, "")}` : null,
    mode,
    regionId: p.region_id,
  };
});

/** 游客选择的大区（cookie）。登录用户以账号资料为准。 */
export const GUEST_REGION_COOKIE = "rc_region";
export async function currentRegion(session: Session | null): Promise<string | null> {
  const store = await cookies();
  const id = session ? session.regionId : (store.get(GUEST_REGION_COOKIE)?.value ?? null);
  if (!id) return null;
  // 大区被后台关闭时视为未选择，要求重新选择
  const { rows } = await getPool().query("select 1 from regions where id = $1 and active", [id]);
  return rows[0] ? id : null;
}

export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) throw new AppError("UNAUTHENTICATED", tt("请先登录"));
  return s;
}

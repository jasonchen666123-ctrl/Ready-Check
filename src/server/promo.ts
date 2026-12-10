import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { AppError } from "./errors";
import { normalizePromo } from "@/lib/promo";
import { tt } from "@/lib/i18n";

/** 注册后多少天内还能补填推广码 */
export const BIND_DAYS = 7;
const newToken = () => randomBytes(18).toString("base64url");

/** 每个推广码的人数：注册总数、近 7 天新注册、近 7/30 天在活、报过名的人 */
const STATS = `
  count(p.id)::int as total,
  count(p.id) filter (where p.created_at > now() - interval '7 days')::int as new7,
  count(p.id) filter (where p.last_seen_at > now() - interval '7 days')::int as active7,
  count(p.id) filter (where p.last_seen_at > now() - interval '30 days')::int as active30,
  count(p.id) filter (where exists (select 1 from signups s where s.user_id = p.id and s.status <> 'withdrawn'))::int as joined`;

export async function listPromos(pool: Pool) {
  const { rows } = await pool.query(
    `select c.code, c.label, c.note, c.active, c.stats_token, c.created_at, ${STATS}
       from promo_codes c left join profiles p on p.referred_by_code = c.code
      group by c.code order by c.active desc, c.created_at desc`,
  );
  const { rows: [all] } = await pool.query(
    `select count(*)::int as users,
            count(*) filter (where referred_by_code is not null)::int as referred,
            count(*) filter (where last_seen_at > now() - interval '7 days')::int as active7
       from profiles`,
  );
  return { codes: rows, overall: all };
}

export async function createPromo(pool: Pool, input: { code?: unknown; label?: unknown; note?: unknown }) {
  const code = normalizePromo(input.code);
  if (!code) throw new AppError("VALIDATION", tt("推广码只能用 3–20 位字母、数字、- 或 _"));
  const label = typeof input.label === "string" ? input.label.trim() : "";
  if (!label || label.length > 60) throw new AppError("VALIDATION", tt("请填写推广员名字（60 字以内）"));
  const note = typeof input.note === "string" && input.note.trim() ? input.note.trim().slice(0, 200) : null;
  const { rows } = await pool.query(
    `insert into promo_codes (code, label, note, stats_token) values ($1, $2, $3, $4)
     on conflict (code) do nothing returning code`,
    [code, label, note, newToken()],
  );
  if (!rows[0]) throw new AppError("VALIDATION", tt("这个推广码已经存在"));
  return { code };
}

export async function updatePromo(pool: Pool, code: string, input: { active?: unknown; label?: unknown; note?: unknown; rotateToken?: unknown }) {
  const sets: string[] = [], vals: unknown[] = [code];
  if (typeof input.active === "boolean") { vals.push(input.active); sets.push(`active = $${vals.length}`); }
  if (typeof input.label === "string" && input.label.trim() && input.label.trim().length <= 60) { vals.push(input.label.trim()); sets.push(`label = $${vals.length}`); }
  if (typeof input.note === "string") { vals.push(input.note.trim().slice(0, 200) || null); sets.push(`note = $${vals.length}`); }
  if (input.rotateToken === true) { vals.push(newToken()); sets.push(`stats_token = $${vals.length}`); }
  if (!sets.length) throw new AppError("VALIDATION", tt("没有要修改的内容"));
  const { rowCount } = await pool.query(`update promo_codes set ${sets.join(", ")} where code = $1`, vals);
  if (!rowCount) throw new AppError("NOT_FOUND", tt("推广码不存在"));
  return { ok: true };
}

/** 管理员查看某个推广码带来的用户（只有昵称和时间，不含邮箱手机号） */
export async function promoUsers(pool: Pool, code: string) {
  const { rows } = await pool.query(
    `select p.id, p.display_name, p.created_at, p.last_seen_at,
            (select count(*)::int from signups s where s.user_id = p.id and s.status <> 'withdrawn') as signups
       from profiles p where p.referred_by_code = $1 order by p.created_at desc limit 500`,
    [code.toUpperCase()],
  );
  return rows;
}

/** 推广员自己看的数据页：只有数字，没有任何用户信息 */
export async function promoStatsByToken(pool: Pool, token: string) {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) throw new AppError("NOT_FOUND", tt("链接无效"));
  const { rows: [c] } = await pool.query(
    `select c.code, c.active, ${STATS}
       from promo_codes c left join profiles p on p.referred_by_code = c.code
      where c.stats_token = $1 group by c.code`,
    [token],
  );
  if (!c) throw new AppError("NOT_FOUND", tt("链接无效或已更换"));
  const { rows: days } = await pool.query(
    `select to_char(d, 'MM-DD') as day,
            (select count(*)::int from profiles p where p.referred_by_code = $1
               and p.created_at >= d and p.created_at < d + interval '1 day') as n
       from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') d
      order by d`,
    [c.code],
  );
  return { ...c, days };
}

/** 老用户补填推广码：注册 7 天内、还没填过才可以 */
export async function promoStatus(pool: Pool, userId: string) {
  const { rows: [p] } = await pool.query(
    `select referred_by_code, created_at > now() - make_interval(days => $2) as recent from profiles where id = $1`,
    [userId, BIND_DAYS],
  );
  return { code: p?.referred_by_code ?? null, canBind: !!p && !p.referred_by_code && p.recent };
}

export async function bindPromo(pool: Pool, userId: string, raw: unknown) {
  const code = normalizePromo(raw);
  if (!code) throw new AppError("VALIDATION", tt("推广码格式不对"));
  const { rowCount } = await pool.query(
    `update profiles set referred_by_code = c.code, referred_at = now()
       from promo_codes c
      where profiles.id = $1 and c.code = $2 and c.active
        and profiles.referred_by_code is null
        and profiles.created_at > now() - make_interval(days => $3)`,
    [userId, code, BIND_DAYS],
  );
  if (!rowCount) {
    const s = await promoStatus(pool, userId);
    if (!s.canBind) throw new AppError("VALIDATION", s.code ? tt("你已经填过推广码了") : tt("只能在注册后 {0} 天内填写推广码", BIND_DAYS));
    throw new AppError("VALIDATION", tt("没有这个推广码，请检查一下"));
  }
  return { code };
}

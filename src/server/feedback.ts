import { z } from "zod";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { isUuid } from "./guards";
import { tt } from "@/lib/i18n";

/** 测试版反馈：登录用户每小时最多 10 条；只有管理员能看列表 */
const input = z.object({
  category: z.enum(["bug", "suggestion", "other"]),
  body: z.string().trim().min(5, "请至少写 5 个字，说清楚发生了什么").max(2000, "最多 2000 字"),
  page: z.string().max(300).default(""),
  user_agent: z.string().max(300).default(""),
  app_version: z.string().max(40).default(""),
});

export async function submitFeedback(db: Queryable, userId: string, raw: unknown) {
  const p = input.safeParse(raw);
  if (!p.success) throw new AppError("VALIDATION", p.error.issues[0]?.message ?? tt("反馈内容无效"));
  const { rows: n } = await db.query("select count(*)::int n from feedback where user_id = $1 and created_at > now() - interval '1 hour'", [userId]);
  if (n[0].n >= 10) throw new AppError("VALIDATION", tt("提交得太频繁了，请稍后再试"));
  const page = p.data.page.startsWith("/") ? p.data.page : "";
  const { rows } = await db.query(
    "insert into feedback (user_id, category, body, page, user_agent, app_version) values ($1,$2,$3,$4,$5,$6) returning id, created_at",
    [userId, p.data.category, p.data.body, page, p.data.user_agent, p.data.app_version],
  );
  return rows[0];
}

export async function listFeedback(db: Queryable, status: string) {
  const st = status === "done" ? "done" : status === "all" ? null : "open";
  const { rows } = await db.query(
    `select f.id, f.category, f.body, f.page, f.user_agent, f.app_version, f.status, f.admin_note, f.created_at, f.handled_at,
            p.id user_id, p.display_name
       from feedback f left join profiles p on p.id = f.user_id
      where ($1::text is null or f.status = $1) order by f.created_at desc limit 300`,
    [st],
  );
  const { rows: c } = await db.query("select status, count(*)::int n from feedback group by status");
  return { items: rows, counts: Object.fromEntries(c.map((r) => [r.status, r.n])) };
}

export async function handleFeedback(db: Queryable, id: string, raw: unknown) {
  if (!isUuid(id)) throw new AppError("NOT_FOUND", tt("反馈不存在"));
  const p = z.object({ status: z.enum(["open", "done"]), admin_note: z.string().max(500).default("") }).safeParse(raw);
  if (!p.success) throw new AppError("VALIDATION", tt("参数无效"));
  const { rowCount } = await db.query(
    "update feedback set status = $2, admin_note = $3, handled_at = case when $2 = 'done' then now() else null end where id = $1",
    [id, p.data.status, p.data.admin_note],
  );
  if (!rowCount) throw new AppError("NOT_FOUND", tt("反馈不存在"));
  return { ok: true };
}

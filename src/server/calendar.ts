import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { AppError } from "./errors";
import { isUuid } from "./guards";
import { LANGS, tl, tt, type Lang } from "@/lib/i18n";

/**
 * 日历：
 * - 订阅地址：玩家在日历 App 里订阅一次，之后进了正式名单 / 替补的团、自己带的团都会自动出现，改时间、取消也会同步。
 * - 单个活动的 .ics：手动加到日历。
 */
const SITE = (process.env.PUBLIC_SITE_URL || "https://readycheckraids.com").replace(/\/+$/, "");
const DURATION_MIN = 180; // 没有结束时间，按 3 小时算
const newToken = () => randomBytes(24).toString("base64url");

export async function calendarToken(pool: Pool, userId: string, rotate = false) {
  if (!rotate) {
    const { rows } = await pool.query("select calendar_token from profiles where id=$1", [userId]);
    if (rows[0]?.calendar_token) return rows[0].calendar_token as string;
  }
  const token = newToken();
  await pool.query("update profiles set calendar_token=$2 where id=$1", [userId, token]);
  return token;
}

type Row = {
  id: string; title: string; status: string; start_at: Date; gather_at: Date; signup_deadline: Date;
  gather_location: string; voice_requirement: string; updated_at: Date | null;
  instance_zh: string; instance_en: string; realm_zh: string; realm_en: string; faction: string;
  my_role: string | null; spec_id: string | null; is_bench: boolean; is_leader: boolean; group_no: number | null;
};

const ROW_SQL = `
  e.id, e.title, e.status, e.start_at, e.gather_at, e.signup_deadline, e.gather_location, e.voice_requirement,
  e.updated_at, i.name_zh as instance_zh, i.name_en as instance_en, r.name_zh as realm_zh, r.name_en as realm_en, e.faction`;

/** 订阅里的活动：最新发布的名单里有我（正式或替补），或者我是团长；最近 30 天到以后 */
async function feedRows(pool: Pool, userId: string): Promise<Row[]> {
  const { rows } = await pool.query(
    `with latest as (
       select distinct on (event_id) event_id, snapshot from roster_versions order by event_id, version desc
     )
     select ${ROW_SQL},
            s.role as my_role, s.spec_id, s.group_no,
            exists (select 1 from jsonb_array_elements(l.snapshot->'bench') b where b->>'signup_id' = s.id::text) as is_bench,
            (e.leader_id = $1) as is_leader
       from events e
       join instances i on i.id = e.instance_id
       join realms r on r.id = e.realm_id
       left join signups s on s.event_id = e.id and s.user_id = $1 and s.status in ('accepted','bench')
       left join latest l on l.event_id = e.id
      where e.status <> 'draft'
        and e.start_at > now() - interval '30 days'
        and (e.leader_id = $1 or (s.id is not null and l.snapshot is not null and (
              exists (select 1 from jsonb_array_elements(l.snapshot->'members') m where m->>'signup_id' = s.id::text)
           or exists (select 1 from jsonb_array_elements(l.snapshot->'bench') b where b->>'signup_id' = s.id::text))))
      order by e.start_at`,
    [userId],
  );
  return rows;
}

// ── iCalendar 格式（RFC 5545）
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/[,;]/g, (c) => "\\" + c);
/** 每行最多 75 个字节，超出折行（续行以空格开头） */
function fold(line: string) {
  const out: string[] = [];
  let cur = "", bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ""; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

function vevent(e: Row, L: Lang) {
  const zh = L === "zh" || L === "zh-TW";
  // 日历从集合时间开始，到开打后 3 小时
  const inst = zh ? e.instance_zh : e.instance_en;
  const realm = zh ? e.realm_zh : e.realm_en;
  const role = e.my_role ? tl(L, e.my_role === "tank" ? "坦克" : e.my_role === "healer" ? "治疗" : "输出") : "";
  const tag = e.status === "cancelled" ? `[${tl(L, "已取消")}] ` : e.is_bench ? `[${tl(L, "替补")}] ` : e.is_leader ? `[${tl(L, "团长")}] ` : "";
  const end = new Date(e.start_at.getTime() + DURATION_MIN * 60_000);
  const gap = Math.round((e.start_at.getTime() - e.gather_at.getTime()) / 60_000);
  const url = `${SITE}/raids/${e.id}`;
  const desc = [
    `${inst} · ${realm}`,
    role && `${tl(L, "职责")}: ${role}${e.group_no ? ` · ${tl(L, "{0} 队", e.group_no)}` : ""}`,
    gap > 0 && tl(L, "日历上的开始时间是集合时间，集合后 {0} 分钟开打", gap),
    e.gather_location && `${tl(L, "集合地点")}: ${e.gather_location}`,
    e.voice_requirement && `${tl(L, "语音")}: ${e.voice_requirement}`,
    url,
  ].filter(Boolean).join("\n");
  return [
    "BEGIN:VEVENT",
    `UID:${e.id}@readycheckraids.com`,
    `DTSTAMP:${stamp(e.updated_at ?? new Date())}`,
    `DTSTART:${stamp(e.gather_at < e.start_at ? e.gather_at : e.start_at)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(`${tag}${e.title} · ${inst}`)}`,
    `LOCATION:${esc(realm)}`,
    `DESCRIPTION:${esc(desc)}`,
    `URL:${url}`,
    `STATUS:${e.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`,
    ...(e.status === "cancelled" ? [] : [
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(e.title)}`, "TRIGGER:-PT30M", "END:VALARM",
    ]),
    "END:VEVENT",
  ];
}

function calendar(name: string, events: string[][]) {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Ready Check//Raids//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(name)}`, "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
    ...events.flat(), "END:VCALENDAR",
  ].map(fold).join("\r\n") + "\r\n";
}

export const pickLang = (v: string | null): Lang => (LANGS.find((l) => l.id === v)?.id ?? "en");

export async function feedIcs(pool: Pool, token: string, L: Lang) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new AppError("NOT_FOUND", tt("链接无效"));
  const { rows } = await pool.query("select id from profiles where calendar_token=$1", [token]);
  if (!rows[0]) throw new AppError("NOT_FOUND", tt("链接无效或已更换"));
  const events = await feedRows(pool, rows[0].id);
  return calendar(tl(L, "Ready Check 团本"), events.map((e) => vevent(e, L)));
}

/** 单个活动（公开或不公开链接的活动都能下载，草稿不行） */
export async function eventIcs(pool: Pool, eventId: string, L: Lang, userId?: string) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows } = await pool.query(
    `select ${ROW_SQL}, s.role as my_role, s.spec_id, s.group_no, (s.status = 'bench') as is_bench, (e.leader_id = $2) as is_leader
       from events e join instances i on i.id = e.instance_id join realms r on r.id = e.realm_id
       left join signups s on s.event_id = e.id and s.user_id = $2 and s.status in ('accepted','bench')
      where e.id = $1 and e.status <> 'draft'`,
    [eventId, userId ?? null],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", tt("活动不存在"));
  return calendar("Ready Check", [vevent(rows[0], L)]);
}

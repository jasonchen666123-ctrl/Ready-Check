import { intlLocale } from "@/lib/i18n";
/** 时区工具：数据库存 UTC，界面按查看者时区显示。 */

function partsIn(date: Date, timeZone: string) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}

/** 某时区的本地时刻 → UTC Date（处理夏令时） */
export function zonedToUtc(y: number, m: number, d: number, h: number, mi: number, timeZone: string): Date {
  let guess = Date.UTC(y, m - 1, d, h, mi);
  for (let i = 0; i < 3; i++) {
    const p = partsIn(new Date(guess), timeZone);
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
    const diff = asUtc - Date.UTC(y, m - 1, d, h, mi);
    if (diff === 0) break;
    guess -= diff;
  }
  return new Date(guess);
}

/**
 * 「今晚」：设备本地今天 18:00 至次日 06:00；凌晨 00:00–05:59 属于上一晚。
 * 返回的 from 不早于 now（只显示尚未开打的活动）。
 */
export function tonightRange(now: Date, timeZone: string) {
  const p = partsIn(now, timeZone);
  // 以本地日期为基准；凌晨归上一晚
  const base = new Date(Date.UTC(p.y, p.m - 1, p.d));
  if (p.h < 6) base.setUTCDate(base.getUTCDate() - 1);
  const next = new Date(base);
  next.setUTCDate(next.getUTCDate() + 1);
  const start = zonedToUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), 18, 0, timeZone);
  const end = zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 6, 0, timeZone);
  return { from: new Date(Math.max(start.getTime(), now.getTime())), to: end };
}

/** 本地某一天 [00:00, 次日 00:00) 的 UTC 区间；date 为 YYYY-MM-DD */
export function localDayRange(date: string, timeZone: string) {
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return {
    from: zonedToUtc(y, m, d, 0, 0, timeZone),
    to: zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timeZone),
  };
}

export function tzAbbr(date: Date, timeZone: string, locale = intlLocale()) {
  return new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "short" })
    .formatToParts(date)
    .find((x) => x.type === "timeZoneName")?.value ?? timeZone;
}

/** 例：12月6日 周六 19:00 */
export function formatLocal(date: Date | string, timeZone: string, opts: { withDate?: boolean } = { withDate: true }) {
  const d = new Date(date);
  const f = new Intl.DateTimeFormat(intlLocale(), {
    timeZone,
    ...(opts.withDate ? { month: "numeric", day: "numeric", weekday: "short" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return f.format(d);
}

/** datetime-local 输入值（本地）↔ ISO */
export function toLocalInput(iso: string | Date, timeZone: string) {
  const p = partsIn(new Date(iso), timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`;
}
export function fromLocalInput(v: string, timeZone: string) {
  const [date, time] = v.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  return zonedToUtc(y, m, d, h, mi, timeZone).toISOString();
}

/** 例：12月6日周六 */
export function formatDate(date: Date | string, timeZone: string) {
  return new Intl.DateTimeFormat(intlLocale(), { timeZone, month: "numeric", day: "numeric", weekday: "short" }).format(new Date(date));
}

import { describe, expect, it } from "vitest";
import { tonightRange, formatLocal, zonedToUtc, localDayRange, toLocalInput, fromLocalInput } from "@/lib/time";
import { eventPhase } from "@/lib/constants";

describe("时区", () => {
  it("同一 UTC 时刻在温哥华和多伦多显示各自当地时间", () => {
    const start = "2026-12-06T03:00:00.000Z";
    expect(formatLocal(start, "America/Toronto", { withDate: false })).toBe("22:00");
    expect(formatLocal(start, "Asia/Shanghai", { withDate: false })).toBe("11:00");
    // 温哥华的 UTC 偏移取决于系统时区库（tzdata 2026 起 BC 省为全年 UTC-7），
    // 这里校验「两地显示的是同一时刻」：把各自的本地时间换回 UTC 应得到同一个瞬间。
    for (const tz of ["America/Vancouver", "America/Toronto"]) {
      const local = toLocalInput(start, tz);
      expect(fromLocalInput(local, tz)).toBe(start);
    }
    expect(formatLocal(start, "America/Vancouver", { withDate: false }))
      .not.toBe(formatLocal(start, "America/Toronto", { withDate: false }));
  });

  it("本地时间转 UTC 处理夏令时", () => {
    expect(zonedToUtc(2026, 7, 1, 20, 0, "America/Toronto").toISOString()).toBe("2026-07-02T00:00:00.000Z");
    expect(zonedToUtc(2026, 12, 1, 20, 0, "America/Toronto").toISOString()).toBe("2026-12-02T01:00:00.000Z");
    const d = localDayRange("2026-12-05", "America/Toronto");
    expect(d.from.toISOString()).toBe("2026-12-05T05:00:00.000Z");
    expect(d.to.toISOString()).toBe("2026-12-06T05:00:00.000Z");
  });

  it("「今晚」= 本地 18:00 至次日 06:00；凌晨归上一晚；不早于现在", () => {
    const tz = "America/Toronto"; // 冬季 UTC-5
    // 本地 12-05 14:00 → 今晚 12-05 18:00 ~ 12-06 06:00
    let r = tonightRange(new Date("2026-12-05T19:00:00Z"), tz);
    expect(r.from.toISOString()).toBe("2026-12-05T23:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-12-06T11:00:00.000Z");
    // 本地 12-06 01:30（跨午夜）→ 仍是 12-05 那一晚，起点为现在
    const now = new Date("2026-12-06T06:30:00Z");
    r = tonightRange(now, tz);
    expect(r.from.toISOString()).toBe(now.toISOString());
    expect(r.to.toISOString()).toBe("2026-12-06T11:00:00.000Z");
    // 本地 06:30 → 已是新的一天，今晚为当天 18:00 起
    r = tonightRange(new Date("2026-12-06T11:30:00Z"), tz);
    expect(r.from.toISOString()).toBe("2026-12-06T23:00:00.000Z");
  });

  it("活动阶段派生：招募中 → 报名关闭 → 进行中 → 已结束", () => {
    const ev = { status: "published", signup_deadline: "2026-12-06T01:00:00Z", start_at: "2026-12-06T03:00:00Z" };
    expect(eventPhase(ev, Date.parse("2026-12-06T00:00:00Z"))).toBe("open");
    expect(eventPhase(ev, Date.parse("2026-12-06T02:00:00Z"))).toBe("closed");
    expect(eventPhase(ev, Date.parse("2026-12-06T04:00:00Z"))).toBe("started");
    expect(eventPhase(ev, Date.parse("2026-12-06T10:00:00Z"))).toBe("completed");
    expect(eventPhase({ ...ev, status: "cancelled" })).toBe("cancelled");
  });
});

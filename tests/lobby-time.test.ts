import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makePool, reset, smallEvent } from "./helpers";
import { listPublicEvents } from "@/server/events";

const pool = makePool();
afterAll(() => pool.end());
beforeEach(() => reset(pool));

/** 指定 UTC 小时、两天后的时间 */
const at = (h: number) => { const d = new Date(Date.now() + 2 * 86400_000); d.setUTCHours(h, 0, 0, 0); return d.toISOString(); };

describe("找团：按开打时间段筛选", () => {
  it("普通时段与跨午夜时段", async () => {
    const day = await smallEvent(pool, { title: "下午团", start_at: at(15), gather_at: at(14), signup_deadline: new Date(Date.now() + 86400_000).toISOString() });
    const late = await smallEvent(pool, { title: "深夜团", start_at: at(23), gather_at: at(22), signup_deadline: new Date(Date.now() + 86400_000).toISOString() });
    const ids = async (f: Record<string, unknown>) => (await listPublicEvents(pool, "cn", { tz: "UTC", ...f })).items.map((e: { id: string }) => e.id);
    // 测试库里还有种子活动，只看这两个
    const pick = async (f: Record<string, unknown>) => (await ids(f)).filter((id) => id === day.id || id === late.id);
    expect(await pick({ hourFrom: 12, hourTo: 18 })).toEqual([day.id]);
    expect(await pick({ hourFrom: 22, hourTo: 2 })).toEqual([late.id]);
    // 换个时区：温哥华冬令时 UTC-8，UTC 15:00 = 当地 7:00
    expect(await pick({ hourFrom: 6, hourTo: 9, tz: "America/Vancouver" })).toEqual([day.id]);
    expect(await pick({})).toEqual([day.id, late.id]);
  });
});

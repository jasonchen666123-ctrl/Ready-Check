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

describe("找团：按语音语言筛选", () => {
  it("选了语言时，不限语言的团也显示", async () => {
    const dl = new Date(Date.now() + 86400_000).toISOString();
    const zh = await smallEvent(pool, { title: "中文团", signup_deadline: dl });
    const en = await smallEvent(pool, { title: "英文团", signup_deadline: dl });
    const any = await smallEvent(pool, { title: "不限", signup_deadline: dl });
    await pool.query("update events set voice_lang = case id when $1 then 'zh' when $2 then 'en' else 'any' end where id in ($1,$2,$3)", [zh.id, en.id, any.id]);
    const mine = [zh.id, en.id, any.id];
    const pick = async (v?: string) => (await listPublicEvents(pool, "cn", { voiceLang: v })).items.map((e: { id: string }) => e.id).filter((id: string) => mine.includes(id)).sort();
    expect(await pick("zh")).toEqual([zh.id, any.id].sort());
    expect(await pick("en")).toEqual([en.id, any.id].sort());
    expect(await pick()).toEqual(mine.slice().sort());
    await pool.query("update events set voice_lang = 'none' where id = $1", [en.id]);
    expect(await pick("none")).toEqual([en.id]);
    expect(await pick("en")).toEqual([any.id]);
  });
});

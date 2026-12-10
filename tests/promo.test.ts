import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makePool, reset, smallEvent, newPlayer, signupBody } from "./helpers";
import { bindPromo, createPromo, listPromos, promoStatsByToken, promoStatus, promoUsers, updatePromo } from "@/server/promo";
import { submitSignup } from "@/server/signups";

const pool = makePool();
beforeEach(() => reset(pool));
afterAll(() => pool.end());

describe("推广码", () => {
  it("创建：统一大写，格式不对或重复会拒绝", async () => {
    await createPromo(pool, { code: "alex-01", label: "Alex" });
    await expect(createPromo(pool, { code: "ALEX-01", label: "又一个" })).rejects.toThrow();
    await expect(createPromo(pool, { code: "a", label: "x" })).rejects.toThrow();
    await expect(createPromo(pool, { code: "有中文", label: "x" })).rejects.toThrow();
    await expect(createPromo(pool, { code: "OKCODE", label: " " })).rejects.toThrow();
    expect((await listPromos(pool)).codes.map((c: { code: string }) => c.code)).toEqual(["ALEX-01"]);
  });

  it("统计注册、7 天活跃、报过名；推广员链接只给数字", async () => {
    await createPromo(pool, { code: "ALEX", label: "Alex" });
    const a = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    const b = await newPlayer(pool, { class_id: "priest", spec_id: "priest-holy" });
    await bindPromo(pool, a.userId, "alex");
    await bindPromo(pool, b.userId, "ALEX");
    await pool.query("update profiles set last_seen_at = now() where id = $1", [a.userId]);
    await pool.query("update profiles set last_seen_at = now() - interval '20 days' where id = $1", [b.userId]);
    const ev = await smallEvent(pool);
    await submitSignup(pool, a.userId, ev.id, signupBody(a.characterId, "rogue-combat", "dps"));

    const c = (await listPromos(pool)).codes[0];
    expect(c).toMatchObject({ total: 2, new7: 2, active7: 1, active30: 2, joined: 1 });

    const pub = await promoStatsByToken(pool, c.stats_token);
    expect(pub).toMatchObject({ code: "ALEX", total: 2, active7: 1, joined: 1 });
    expect(pub.days).toHaveLength(14);
    expect(JSON.stringify(pub)).not.toContain(a.userId);
    expect(pub).not.toHaveProperty("stats_token");
    expect(pub).not.toHaveProperty("label");

    expect((await promoUsers(pool, "alex")).length).toBe(2);
    // 更换数据链接后旧链接失效
    await updatePromo(pool, "ALEX", { rotateToken: true });
    await expect(promoStatsByToken(pool, c.stats_token)).rejects.toThrow();
  });

  it("补填：只能填一次、只能填启用中的码、只能在注册 7 天内", async () => {
    await createPromo(pool, { code: "ALEX", label: "Alex" });
    await createPromo(pool, { code: "BOB", label: "Bob" });
    await updatePromo(pool, "BOB", { active: false });
    const a = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    await expect(bindPromo(pool, a.userId, "BOB")).rejects.toThrow();
    await expect(bindPromo(pool, a.userId, "NOPE")).rejects.toThrow();
    expect(await promoStatus(pool, a.userId)).toEqual({ code: null, canBind: true });
    await bindPromo(pool, a.userId, "ALEX");
    await expect(bindPromo(pool, a.userId, "ALEX")).rejects.toThrow(/已经填过/);
    expect(await promoStatus(pool, a.userId)).toEqual({ code: "ALEX", canBind: false });

    const old = await newPlayer(pool, { class_id: "mage", spec_id: "mage-frost" });
    await pool.query("update profiles set created_at = now() - interval '8 days' where id = $1", [old.userId]);
    await expect(bindPromo(pool, old.userId, "ALEX")).rejects.toThrow(/7 天/);
  });
});

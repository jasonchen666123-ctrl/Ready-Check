import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { makePool, reset, expectCode, signupBody, eventAs, hours } from "./helpers";
import { createCharacter, listCharacters, updateCharacter } from "@/server/characters";
import { listPublicEvents } from "@/server/events";
import { submitSignup, listSignupCharacters } from "@/server/signups";
import { setProfileRegion } from "@/server/regions";
import { loadDictionary } from "@/server/dictionary";

const pool = makePool();
const US_LEADER = "00000000-0000-4000-8000-000000000011";
const ASHE = "00000000-0000-4000-8000-000000000012";
const NEWBIE = "00000000-0000-4000-8000-000000000013";

beforeAll(async () => {});
beforeEach(async () => {
  await reset(pool);
});
afterAll(async () => {
  await pool.end();
});

const regionOfProfile = async (id: string) =>
  (await pool.query("select region_id from profiles where id = $1", [id])).rows[0].region_id as string | null;

const base = {
  instance_id: "ubrs", style_id: "pug", loot_id: "roll",
  gather_at: hours(47), start_at: hours(48), signup_deadline: hours(24), max_size: 5, quota_tank: 1, quota_healer: 1, quota_dps: 3,
};

describe("大区 → 区服 → 角色", () => {
  it("首次注册必须选择大区；大区保存在账号资料里，换设备重新登录仍是美服", async () => {
    expect(await regionOfProfile(NEWBIE)).toBeNull();
    await expectCode(createCharacter(pool, NEWBIE, null, {}), "REGION_REQUIRED");
    await expectCode(listPublicEvents(pool, null, {}), "REGION_REQUIRED");
    await expectCode(setProfileRegion(pool, NEWBIE, "atlantis"), "VALIDATION");
    await setProfileRegion(pool, NEWBIE, "us");
    // 「换设备」= 服务端重新读取资料，不依赖本地存储
    expect(await regionOfProfile(NEWBIE)).toBe("us");
  });

  it("未开放的大区和区服不能选择", async () => {
    try {
      await pool.query("update regions set active = false where id = 'tw'");
      await expectCode(setProfileRegion(pool, NEWBIE, "tw"), "VALIDATION");
      const dict = await loadDictionary(pool, true);
      expect(dict.regions.map((r) => r.id)).not.toContain("tw");
      expect(dict.realms.some((r) => r.region_id === "tw")).toBe(false);
      await pool.query("update realms set active = false where id = 'us-rp'");
      await expectCode(
        createCharacter(pool, ASHE, "us", { name: "Rp", realm_id: "us-rp", race_id: "human", class_id: "rogue", level: 60, roles: [] }),
        "VALIDATION",
      );
    } finally {
      await pool.query("update regions set active = true where id = 'tw'");
      await pool.query("update realms set active = true where id = 'us-rp'");
      await loadDictionary(pool, true);
    }
  });

  it("美服玩家只看到美服团和美服区服", async () => {
    const list = (await listPublicEvents(pool, "us", {})).items as { realm_id: string; title: string }[];
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((e) => e.realm_id.startsWith("us-"))).toBe(true);
    // 传入国服区服做筛选也不会越界
    expect((await listPublicEvents(pool, "us", { realm: "cn-pvp" })).items).toEqual([]);
    const dict = await loadDictionary(pool);
    expect(dict.realms.filter((r) => r.region_id === "us").map((r) => r.id).sort()).toEqual(["us-normal", "us-pvp", "us-rp", "us-rppvp"]);
  });

  it("同一玩家在区服 A 登记盗贼、区服 B 登记法师，两条角色独立保存；换设备后都能加载", async () => {
    const mine = (await listCharacters(pool, ASHE, "us")) as { name: string; realm_id: string; class_id: string; faction: string }[];
    expect(mine.map((c) => [c.name, c.realm_id, c.class_id]).sort()).toEqual([
      ["Ashe", "us-pvp", "rogue"],
      ["Ashfire", "us-normal", "mage"],
    ]);
    // 修改一个不会覆盖另一个
    const rogue = (await listCharacters(pool, ASHE, "us")).find((c: { name: string }) => c.name === "Ashe")!;
    await updateCharacter(pool, ASHE, "us", rogue.id, { name: "Ashe", realm_id: "us-pvp", race_id: "human", class_id: "rogue", level: 59, roles: ["dps"] });
    const after = await listCharacters(pool, ASHE, "us");
    expect(after.find((c: { name: string }) => c.name === "Ashfire")!.level).toBe(60);
    expect(after.find((c: { name: string }) => c.name === "Ashe")!.level).toBe(59);
    // 角色列表按大区返回，不混入其他大区
    expect(await listCharacters(pool, ASHE, "cn")).toEqual([]);
  });

  it("阵营由种族决定；职业受种族限制；天裔按势力分为两个种族", async () => {
    const mk = (race_id: string, class_id: string, name = `X${race_id}${class_id}`) =>
      createCharacter(pool, ASHE, "us", { name, realm_id: "us-rp", race_id, class_id, level: 60, roles: [] });
    expect((await mk("undead", "paladin")).faction).toBe("horde"); // 魔兽无限：亡灵可以当圣骑士
    expect((await mk("human", "hunter")).faction).toBe("alliance");
    expect((await mk("skyborne_a", "mage")).faction).toBe("alliance");
    expect((await mk("skyborne_h", "shaman")).faction).toBe("horde");
    await expectCode(mk("tauren", "mage"), "VALIDATION");
    await expectCode(mk("skyborne_a", "shaman"), "VALIDATION");
    // 前端传 faction 也会被忽略
    const c = await createCharacter(pool, ASHE, "us", { name: "Liar", realm_id: "us-rp", race_id: "orc", class_id: "warrior", faction: "alliance", level: 60, roles: [] });
    expect(c.faction).toBe("horde");
  });

  it("同账号同区服角色名不区分大小写唯一；不同区服可以同名；不能登记到其他大区", async () => {
    const mk = (name: string, realm_id: string) =>
      createCharacter(pool, ASHE, "us", { name, realm_id, race_id: "human", class_id: "warrior", level: 60, roles: [] });
    expect((await expectCode(mk("ASHE", "us-pvp"), "VALIDATION")).message).toContain("同名");
    await mk("Ashe", "us-rp");
    await expectCode(mk("Kael", "cn-pvp"), "VALIDATION");
  });

  it("在区服 B 报名时，报名表不会出现区服 A 的角色；后端也拒绝用 A 角色报名 B 的团", async () => {
    const evB = await eventAs(pool, US_LEADER, { ...base, title: "B 服斯坦索姆", realm_id: "us-normal", faction: "alliance" }, { publish: true });
    const opts = await listSignupCharacters(pool, ASHE, evB.id);
    expect(opts.characters.map((c: { name: string }) => c.name)).toEqual(["Ashfire"]);
    const rogue = (await listCharacters(pool, ASHE, "us")).find((c: { name: string }) => c.name === "Ashe")!;
    await expectCode(submitSignup(pool, ASHE, evB.id, signupBody(rogue.id, "rogue-combat", "dps")), "CHARACTER_MISMATCH");
    const mage = opts.characters[0];
    const s = await submitSignup(pool, ASHE, evB.id, signupBody(mage.id, "mage-frost", "dps"));
    expect(s.status).toBe("pending");
  });

  it("没有匹配角色时报名表为空，添加该区服角色后即可报名", async () => {
    const ev = await eventAs(pool, US_LEADER, { ...base, title: "RP 服部落团", realm_id: "us-rp", faction: "horde" }, { publish: true });
    expect((await listSignupCharacters(pool, ASHE, ev.id)).characters).toEqual([]);
    const c = await createCharacter(pool, ASHE, "us", { name: "Zuljin", realm_id: "us-rp", race_id: "troll", class_id: "hunter", level: 60, spec_id: "hunter-mm", roles: ["dps"] });
    expect((await listSignupCharacters(pool, ASHE, ev.id)).characters.map((x: { id: string }) => x.id)).toEqual([c.id]);
    await submitSignup(pool, ASHE, ev.id, signupBody(c.id, "hunter-mm", "dps"));
  });

  it("建团时大区、区服、阵营从出团角色带入；不能用别人的或其他大区的角色", async () => {
    const thalia = (await listCharacters(pool, US_LEADER, "us")).find((c: { name: string }) => c.name === "Thalia")!;
    const ev = await eventAs(pool, US_LEADER, { ...base, title: "带入测试", leader_character_id: thalia.id, realm_id: "us-pvp", faction: "horde" }, { publish: true });
    const { rows } = await pool.query("select realm_id, faction from events where id = $1", [ev.id]);
    expect([rows[0].realm_id, rows[0].faction]).toEqual(["us-normal", "alliance"]);
    const ashe = (await listCharacters(pool, ASHE, "us"))[0];
    await expectCode(eventAs(pool, US_LEADER, { ...base, title: "冒用", leader_character_id: ashe.id, realm_id: "us-pvp" }), "FORBIDDEN");
    const cnChar = (await pool.query("select id from characters where user_id = '00000000-0000-4000-8000-000000000001' limit 1")).rows[0].id;
    await pool.query("update profiles set region_id='us' where id='00000000-0000-4000-8000-000000000001'");
    await expectCode(
      eventAs(pool, "00000000-0000-4000-8000-000000000001", { ...base, title: "跨区", leader_character_id: cnChar, realm_id: "us-pvp" }),
      "VALIDATION",
    );
  });
});

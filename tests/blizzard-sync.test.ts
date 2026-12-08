import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// 不连真的暴雪：lookupCharacter 返回固定资料
const fake = vi.hoisted(() => ({ data: null as any }));
vi.mock("@/server/blizzard", async (orig) => {
  const real: any = await orig();
  return { ...real, lookupCharacter: vi.fn(async () => fake.data), fetchArmory: vi.fn(async () => ({ raids: [], equipment: [], fetched_at: new Date().toISOString(), partial: false })) };
});

import { mapRuleset, parseProfile, characterSlug, parseRaids, parseEquipment, pickName, averageItemLevel } from "@/server/blizzard";
import { createCharacter, updateCharacter, previewBlizzard, characterArmory } from "@/server/characters";
import { makePool, reset } from "./helpers";
import type { Pool } from "pg";

let pool: Pool;
const U = "00000000-0000-4000-8000-000000000777";
beforeAll(async () => { pool = makePool(); });
afterAll(async () => { await pool.end(); });
beforeEach(async () => {
  await reset(pool);
  await pool.query("insert into profiles (id, display_name, region_id) values ($1,'同步测试','us') on conflict do nothing", [U]);
  fake.data = { name: "Thalia", surname: "Brightwind", level: 42, class_id: "mage", race_id: "gnome", faction: "alliance", ruleset_id: "pvp", ruleset_name: "PvP", item_level: 51 };
});

describe("解析暴雪角色资料", () => {
  it("名字和姓氏拼成查询用的小写串", () => {
    expect(characterSlug("Anduin", "Wrynn")).toBe("anduin-wrynn");
    expect(characterSlug(" Thrall ", null)).toBe("thrall");
  });
  it("规则类型名对应到本站规则集", () => {
    expect(mapRuleset({ name: "PvP" })).toBe("pvp");
    expect(mapRuleset({ name: "RP-PvP" })).toBe("rppvp");
    expect(mapRuleset({ name: "Roleplay" })).toBe("rp");
    expect(mapRuleset({ name: "Normal" })).toBe("normal");
    expect(mapRuleset({ name: "Hardcore Seasonal" })).toBeNull();
  });
  it("职业、种族、阵营按暴雪编号或英文名识别", () => {
    const b = parseProfile({
      name: "Thalia", surname: "Brightwind", level: 42, faction: { type: "HORDE" },
      character_class: { id: 7, name: "Shaman" }, race: { id: 99, name: "Skyborne" },
      ruleset: { id: 3, name: "PvP" }, equipped_item_level: 51,
    });
    expect(b).toMatchObject({ class_id: "shaman", race_id: "skyborne_h", faction: "horde", ruleset_id: "pvp", item_level: 51, level: 42 });
  });
});

describe("保存角色时核对暴雪资料", () => {
  it("勾选同步时用暴雪的资料覆盖，并标记为暴雪同步", async () => {
    const c = await createCharacter(pool, U, "us", {
      name: "thalia", surname: "brightwind", realm_id: "us-normal", race_id: "human", class_id: "warrior", level: 60, sync: true,
    });
    expect(c).toMatchObject({ name: "Thalia", surname: "Brightwind", level: 42, class_id: "mage", race_id: "gnome", realm_id: "us-pvp", bnet_item_level: 51 });
    expect(c.bnet_synced_at).toBeTruthy();
  });
  it("不勾同步就是自填；同步过的角色手动改了等级就不再算同步", async () => {
    const self = await createCharacter(pool, U, "us", { name: "Self", surname: "Made", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 60 });
    expect(self.bnet_synced_at).toBeNull();
    const c = await createCharacter(pool, U, "us", { name: "Thalia", surname: "Brightwind", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 42, sync: true });
    const same = await updateCharacter(pool, U, "us", c.id, { name: "Thalia", surname: "Brightwind", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 42, spec_id: null, roles: [] });
    expect(same.bnet_synced_at).toBeTruthy();
    const edited = await updateCharacter(pool, U, "us", c.id, { name: "Thalia", surname: "Brightwind", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 60, roles: [] });
    expect(edited.bnet_synced_at).toBeNull();
    expect(edited.bnet_item_level).toBeNull();
  });
  it("暴雪查不到就报错，不会保存成同步", async () => {
    fake.data = null;
    await expect(createCharacter(pool, U, "us", { name: "Nobody", surname: "Here", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 5, sync: true }))
      .rejects.toThrow(/没找到这个角色/);
    await expect(previewBlizzard("us", { name: "Nobody", surname: "Here" })).rejects.toThrow(/没找到这个角色/);
  });
  it("同名不同姓可以并存", async () => {
    await createCharacter(pool, U, "us", { name: "Alex", surname: "Storm", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 60 });
    await createCharacter(pool, U, "us", { name: "Alex", surname: "Wind", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 60 });
    await expect(createCharacter(pool, U, "us", { name: "alex", surname: "storm", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 60 })).rejects.toThrow();
  });
});

describe("悬浮卡片：副本经验和装备", () => {
  it("整理副本击杀：首领进度、全通次数、最近一次", () => {
    const raids = parseRaids({ expansions: [{ instances: [{
      instance: { name: "Onyxia's Lair" },
      modes: [{ progress: { completed_count: 1, total_count: 1, encounters: [{ encounter: { name: "Onyxia" }, completed_count: 3, last_kill_timestamp: 1764979200000 }] } }],
    }, {
      instance: { name: "Hyjal Summit" },
      modes: [{ progress: { completed_count: 2, total_count: 5, encounters: [
        { completed_count: 2, last_kill_timestamp: 1764900000000 }, { completed_count: 1, last_kill_timestamp: 1764800000000 }] } }],
    }] }] });
    expect(raids[0]).toMatchObject({ name: "Onyxia's Lair", bosses_killed: 1, bosses_total: 1, full_clears: 3, boss_kills: 3 });
    expect(raids[1]).toMatchObject({ name: "Hyjal Summit", bosses_killed: 2, bosses_total: 5, full_clears: 0, boss_kills: 3 });
  });
  it("整理装备：部位、名字、品质、装等、附魔；多语言名字按界面语言取", () => {
    const eq = parseEquipment({ equipped_items: [
      { item: { id: 16914 }, slot: { type: "HEAD", name: { en_US: "Head", zh_CN: "头部" } }, name: { en_US: "Netherwind Crown", zh_CN: "灵风头冠" },
        quality: { type: "EPIC" }, enchantments: [{ display_string: { en_US: "+8 Intellect", zh_CN: "+8 智力" } }] },
      { slot: { type: "NECK", name: "Neck" }, name: "", quality: { type: "RARE" } },
    ] }, "zh");
    expect(eq).toEqual([{ slot: "头部", slot_type: "HEAD", name: "灵风头冠", quality: "EPIC", item_level: null, enchants: ["+8 智力"], _id: 16914 }]);
    expect(pickName({ en_US: "Ring", zh_TW: "戒指" }, "zh")).toBe("戒指");
    expect(pickName({ en_US: "Ring", zh_TW: "戒指" }, "en")).toBe("Ring");
  });
  it("平均装等不算衬衣和战袍，查不到装等的件数会标出来", () => {
    const it = (slot_type: string, item_level: number | null) => ({ slot: slot_type, slot_type, name: "x", quality: null, item_level, enchants: [] });
    expect(averageItemLevel([it("HEAD", 70), it("CHEST", 66), it("SHIRT", 1), it("LEGS", null)]))
      .toEqual({ item_level: 68, item_level_known: 2, item_level_slots: 3 });
  });
  it("只有本人和报过名的活动的团长能看；自填角色不去查暴雪", async () => {
    const self = await createCharacter(pool, U, "us", { name: "Self", surname: "Made", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 60 });
    expect(await characterArmory(pool, U, self.id, "zh")).toMatchObject({ source: "self" });
    const synced = await createCharacter(pool, U, "us", { name: "Thalia", surname: "Brightwind", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 42, sync: true });
    expect(await characterArmory(pool, U, synced.id, "zh")).toMatchObject({ source: "blizzard", raids: [] });
    const stranger = "00000000-0000-4000-8000-000000000778";
    await pool.query("insert into profiles (id, display_name, region_id) values ($1,'路人','us') on conflict do nothing", [stranger]);
    await expect(characterArmory(pool, stranger, synced.id, "zh")).rejects.toThrow(/角色不存在/);
  });
});

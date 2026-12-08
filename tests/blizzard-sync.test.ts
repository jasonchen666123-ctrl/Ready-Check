import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// 不连真的暴雪：lookupCharacter 返回固定资料
const fake = vi.hoisted(() => ({ data: null as any }));
vi.mock("@/server/blizzard", async (orig) => {
  const real: any = await orig();
  return { ...real, lookupCharacter: vi.fn(async () => fake.data), fetchArmory: vi.fn(async () => ({ raids: [], equipment: [], fetched_at: new Date().toISOString(), partial: false })) };
});

import { mapRuleset, parseProfile, characterSlug, parseRaids, parseEquipment, parseItemDetail, pickName, averageItemLevel } from "@/server/blizzard";
import { createCharacter, updateCharacter, previewBlizzard, characterArmory, importFromBnet } from "@/server/characters";
import { linkBnetAccount, bnetAccountStatus, unlinkBnetAccount } from "@/server/bnet-account";
import { parseAccountCharacter } from "@/server/blizzard";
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
  // U 的战网账号里有 Thalia Brightwind
  await linkBnetAccount(pool, U, "us", { bnetId: 1001, battletag: "Thalia#1234", characters: [
    { character_id: 555, slug: "thalia-brightwind", name: "Thalia", level: 42, class_id: "mage", race_id: "gnome", faction: "alliance" },
    { character_id: 556, slug: "nobody-here", name: "Nobody", level: 12, class_id: "mage", race_id: "gnome", faction: "alliance" },
  ] });
});
const V = "00000000-0000-4000-8000-000000000779";
async function other() {
  await pool.query("insert into profiles (id, display_name, region_id) values ($1,'别人','us') on conflict do nothing", [V]);
}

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
    expect(c.bnet_verified_at).toBeTruthy();
  });
  it("不在自己战网账号里的角色不能同步，也读不到", async () => {
    await expect(createCharacter(pool, U, "us", { name: "Someone", surname: "Else", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 60, sync: true }))
      .rejects.toThrow(/只能同步你自己暴雪账号里的角色/);
    await expect(previewBlizzard(pool, U, "us", { name: "Someone", surname: "Else" })).rejects.toThrow(/只能同步你自己暴雪账号里的角色/);
    await other();
    await expect(createCharacter(pool, V, "us", { name: "Thalia", surname: "Brightwind", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 60, sync: true }))
      .rejects.toThrow(/只能同步你自己暴雪账号里的角色/);
  });
  it("别人认证过的角色名，手填也登记不了；先手填的冒充者在主人认证后失去资格", async () => {
    await other();
    const fake = await createCharacter(pool, V, "us", { name: "Thalia", surname: "Brightwind", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 60 });
    expect(fake.bnet_verified_at).toBeNull();
    await createCharacter(pool, U, "us", { name: "Thalia", surname: "Brightwind", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 42, sync: true });
    await expect(createCharacter(pool, V, "us", { name: "thalia", surname: "brightwind", realm_id: "us-normal", race_id: "gnome", class_id: "mage", level: 60 }))
      .rejects.toThrow(/已经由它的主人用暴雪账号认证过/);
    await expect(updateCharacter(pool, V, "us", fake.id, { name: "Thalia", surname: "Brightwind", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 59, roles: [] }))
      .rejects.toThrow(/已经由它的主人用暴雪账号认证过/);
  });
  it("一个战网账号只能绑一个本站账号", async () => {
    await other();
    await expect(linkBnetAccount(pool, V, "us", { bnetId: 1001, battletag: "Thalia#1234", characters: [] })).rejects.toThrow(/已经绑定了另一个/);
  });
  it("连接战网时已登记的同名角色自动认证；改名字就不再认证；解除绑定全部变回未认证", async () => {
    const c = await createCharacter(pool, U, "us", { name: "Nobody", surname: "Here", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 12 });
    expect(c.bnet_verified_at).toBeNull();
    const r = await linkBnetAccount(pool, U, "us", { bnetId: 1001, battletag: "Thalia#1234", characters: [
      { character_id: 556, slug: "nobody-here", name: "Nobody", level: 12, class_id: "mage", race_id: "gnome", faction: "alliance" },
    ] });
    expect(r).toEqual({ characters: 1, verified: 1 });
    const st = await bnetAccountStatus(pool, U, "us");
    expect(st.linked?.battletag).toBe("Thalia#1234");
    expect(st.characters[0]).toMatchObject({ name: "Nobody", added_id: c.id });
    const renamed = await updateCharacter(pool, U, "us", c.id, { name: "Nobody", surname: "There", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 12, roles: [] });
    expect(renamed.bnet_verified_at).toBeNull();
    const back = await updateCharacter(pool, U, "us", c.id, { name: "Nobody", surname: "Here", realm_id: "us-pvp", race_id: "gnome", class_id: "mage", level: 12, roles: [], sync: true });
    expect(back.bnet_verified_at).toBeTruthy();
    await unlinkBnetAccount(pool, U);
    const { rows } = await pool.query("select bnet_verified_at from characters where id = $1", [c.id]);
    expect(rows[0].bnet_verified_at).toBeNull();
    expect((await bnetAccountStatus(pool, U, "us")).linked).toBeNull();
  });
  it("从战网角色列表一键添加", async () => {
    const r = await importFromBnet(pool, U, "us", { character_id: "555" });
    expect(r.character).toMatchObject({ name: "Thalia", surname: "Brightwind", realm_id: "us-pvp", class_id: "mage" });
    expect(r.character.bnet_verified_at).toBeTruthy();
    expect(r.ruleset_guessed).toBe(false);
    await expect(importFromBnet(pool, U, "us", { character_id: "999" })).rejects.toThrow(/只能同步/);
  });
  it("战网角色列表的一项：链接里取「名字-姓氏」", () => {
    expect(parseAccountCharacter({ id: 77, name: "Thalia", level: 30, character: { href: "https://us.api.blizzard.com/profile/wow/character/thalia-brightwind?namespace=profile-forever-us" },
      playable_class: { id: 8 }, playable_race: { id: 7 }, faction: { type: "ALLIANCE" } }))
      .toEqual({ character_id: 77, slug: "thalia-brightwind", name: "Thalia", level: 30, class_id: "mage", race_id: "gnome", faction: "alliance" });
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
    await expect(previewBlizzard(pool, U, "us", { name: "Nobody", surname: "Here" })).rejects.toThrow(/没找到这个角色/);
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
    expect(eq).toMatchObject([{ id: 16914, slot: "头部", slot_type: "HEAD", name: "灵风头冠", quality: "EPIC", item_level: null, enchants: ["+8 智力"], icon: null }]);
    expect(eq).toHaveLength(1);
  });
  it("点开装备的详细资料：绑定、护甲、武器伤害、属性、效果、需求、套装", () => {
    const L = (en: string, zh: string) => ({ en_US: en, zh_CN: zh });
    const [w] = parseEquipment({ equipped_items: [{
      item: { id: 19019 }, slot: { type: "MAIN_HAND", name: "Main Hand" }, name: L("Thunderfury", "雷霆之怒"), quality: { type: "LEGENDARY" },
      binding: { name: L("Binds when picked up", "拾取后绑定") }, inventory_type: { name: L("One-Hand", "单手") }, item_subclass: { name: L("Sword", "剑") },
      armor: { display: { display_string: L("10 Armor", "10点护甲") } },
      weapon: { damage: { display_string: L("44 - 115 Damage", "44 - 115 伤害") }, attack_speed: { display_string: L("Speed 1.90", "速度 1.90") }, dps: { display_string: L("(41.8 damage per second)", "（每秒伤害41.8）") } },
      stats: [{ display: { display_string: L("+5 Agility", "+5 敏捷"), color: { r: 255, g: 255, b: 255 } } }, { is_negated: true, display: { display_string: L("-3 Spirit", "-3 精神") } }],
      spells: [{ description: L("Chance on hit: Blasts your enemy with lightning", "击中时可能：用闪电攻击敌人") }],
      requirements: { level: { display_string: L("Requires Level 60", "需要等级 60") } },
      durability: { display_string: L("Durability 125 / 125", "耐久度 125 / 125") },
      set: { display_string: L("Netherwind Regalia (1/8)", "灵风套装 (1/8)"), items: [{ item: { name: L("Netherwind Crown", "灵风头冠") }, is_equipped: true }], effects: [{ display_string: L("(3) Set: +10 Spell", "(3) 套装：+10 法术"), is_active: false }] },
    }] }, "zh");
    expect(w.detail).toEqual({
      binding: "拾取后绑定", unique: null, inventory_type: "单手", subclass: "剑", armor: "10点护甲",
      damage: "44 - 115 伤害", speed: "速度 1.90", dps: "（每秒伤害41.8）",
      stats: [{ text: "+5 敏捷", bonus: false, negative: false }, { text: "-3 精神", bonus: false, negative: true }],
      spells: ["击中时可能：用闪电攻击敌人"], requirements: ["需要等级 60"], durability: "耐久度 125 / 125", description: null,
      set: { name: "灵风套装 (1/8)", items: [{ name: "灵风头冠", equipped: true }], effects: [{ text: "(3) 套装：+10 法术", active: false }] },
    });
    expect(pickName({ en_US: "Ring", zh_TW: "戒指" }, "zh")).toBe("戒指");
    expect(pickName({ en_US: "Ring", zh_TW: "戒指" }, "en")).toBe("Ring");
  });
  it("平均装等不算衬衣和战袍，查不到装等的件数会标出来", () => {
    const it = (slot_type: string, item_level: number | null) => ({ id: null, slot: slot_type, slot_type, name: "x", quality: null, item_level, enchants: [], icon: null, detail: parseItemDetail({}, "en") });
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

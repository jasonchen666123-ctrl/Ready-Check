import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// 不连真的暴雪：lookupCharacter 返回固定资料
const fake = vi.hoisted(() => ({ data: null as any }));
vi.mock("@/server/blizzard", async (orig) => {
  const real: any = await orig();
  return { ...real, lookupCharacter: vi.fn(async () => fake.data) };
});

import { mapRuleset, parseProfile, characterSlug } from "@/server/blizzard";
import { createCharacter, updateCharacter, previewBlizzard } from "@/server/characters";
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

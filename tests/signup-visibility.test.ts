import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makePool, reset, smallEvent, newPlayer, signupBody, LEADER } from "./helpers";
import { getEventForViewer, getEventForLeader, updateEvent } from "@/server/events";
import { submitSignup } from "@/server/signups";

const pool = makePool();
beforeEach(() => reset(pool));
afterAll(() => pool.end());

describe("报名表对团员公开", () => {
  it("默认只有团长能看到报名表", async () => {
    const ev = await smallEvent(pool);
    const a = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    await submitSignup(pool, a.userId, ev.id, signupBody(a.characterId, "rogue-combat", "dps", { private_note: "只给团长看" }));
    expect((await getEventForViewer(pool, ev.id, { id: a.userId })).signupList).toBeNull();
    const lead = await getEventForViewer(pool, ev.id, { id: LEADER });
    expect(lead.signupList).toHaveLength(1);
  });

  it("打开后：报了名的玩家能看到所有人；没报名的人、游客看不到；不带备注、录取状态和角色 id", async () => {
    const ev = await smallEvent(pool, { signups_visible: true });
    const a = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    const b = await newPlayer(pool, { class_id: "priest", spec_id: "priest-holy" });
    const outsider = await newPlayer(pool, { class_id: "mage", spec_id: "mage-frost" });
    await submitSignup(pool, a.userId, ev.id, signupBody(a.characterId, "rogue-combat", "dps", { private_note: "只给团长看" }));
    await submitSignup(pool, b.userId, ev.id, signupBody(b.characterId, "priest-holy", "healer"));

    const seen = (await getEventForViewer(pool, ev.id, { id: a.userId })).signupList!;
    expect(seen.map((x) => x.role).sort()).toEqual(["dps", "healer"]);
    for (const row of seen) {
      expect(row).not.toHaveProperty("private_note");
      expect(row).not.toHaveProperty("status");
      expect(row).not.toHaveProperty("character_id");
      expect(row).not.toHaveProperty("user_id");
    }
    expect((await getEventForViewer(pool, ev.id, { id: outsider.userId })).signupList).toBeNull();
    expect((await getEventForViewer(pool, ev.id, null)).signupList).toBeNull();
  });

  it("团长可以在编辑里随时关掉", async () => {
    const ev = await smallEvent(pool, { signups_visible: true });
    const a = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    await submitSignup(pool, a.userId, ev.id, signupBody(a.characterId, "rogue-combat", "dps"));
    const cur = await getEventForLeader(pool, LEADER, ev.id);
    expect(cur.signups_visible).toBe(true);
    const { rows } = await pool.query("select leader_character_id from events where id=$1", [ev.id]);
    await updateEvent(pool, LEADER, ev.id, { ...cur, leader_character_id: rows[0].leader_character_id, signups_visible: false });
    expect((await getEventForViewer(pool, ev.id, { id: a.userId })).signupList).toBeNull();
  });
});

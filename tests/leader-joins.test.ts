import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makePool, reset, smallEvent, LEADER, leaderCharacter } from "./helpers";
import { updateEvent, getEventForLeader } from "@/server/events";
import { createCharacter } from "@/server/characters";

const pool = makePool();
beforeEach(() => reset(pool));
afterAll(() => pool.end());

async function leaderSignups(eventId: string) {
  const { rows } = await pool.query(
    "select character_id, status, role, attendance, char_snapshot->>'name' as name from signups where event_id=$1 and user_id=$2",
    [eventId, LEADER],
  );
  return rows;
}

describe("团长自己的出团角色进名单", () => {
  it("勾了「我也上」：出团角色自动进正式名单（已录取、确定参加），不用自己报名", async () => {
    const ev = await smallEvent(pool, { leader_joins: true });
    const rows = await leaderSignups(ev.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "accepted", attendance: "confirmed" });
    const { rows: e } = await pool.query("select leader_character_id from events where id=$1", [ev.id]);
    expect(rows[0].character_id).toBe(e[0].leader_character_id);
  });
  it("没勾：团长只组织不上，名单里没有团长", async () => {
    const ev = await smallEvent(pool, { leader_joins: false });
    expect(await leaderSignups(ev.id)).toHaveLength(0);
  });
  it("编辑时换了出团角色，名单里的团长角色跟着换", async () => {
    const ev = await smallEvent(pool, { leader_joins: true });
    const other = await createCharacter(pool, LEADER, "cn", {
      name: "换个号", realm_id: "cn-pvp", race_id: (await pool.query("select id from races where faction='alliance' limit 1")).rows[0].id,
      class_id: "warrior", level: 60, spec_id: "warrior-prot", roles: ["tank"],
    }).catch(async () => ({ id: await leaderCharacter(pool, LEADER, "cn-pvp", "alliance") }));
    const cur = await getEventForLeader(pool, LEADER, ev.id);
    await updateEvent(pool, LEADER, ev.id, { ...cur, leader_character_id: other.id });
    const rows = await leaderSignups(ev.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].character_id).toBe(other.id);
  });
});

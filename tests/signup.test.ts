import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makePool, reset, newPlayer, smallEvent, expectCode, signupBody, hours, PLAYER, LEADER, eventAs } from "./helpers";
import { submitSignup, withdrawSignup, updateSignup, reviewSignup } from "@/server/signups";
import { listCharacters, removeCharacter } from "@/server/characters";
import { createEvent } from "@/server/events";

const pool = makePool();
afterAll(() => pool.end());
beforeEach(() => reset(pool));

describe("报名", () => {
  it("提交后为待审核，出勤意向与审核状态分开保存，并保存角色快照", async () => {
    const ev = await smallEvent(pool);
    const p = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    const s = await submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "rogue-combat", "dps", { attendance: "bench_ok" }));
    expect(s.status).toBe("pending");
    expect(s.attendance).toBe("bench_ok");
    expect(s.char_snapshot).toMatchObject({ class_id: "rogue", spec_id: "rogue-combat", level: 60 });
    // 之后改角色不回写快照
    await pool.query("update characters set level = 59 where id = $1", [p.characterId]);
    const { rows } = await pool.query("select char_snapshot from signups where id=$1", [s.id]);
    expect(rows[0].char_snapshot.level).toBe(60);
  });

  it("同一账号重复报名（含并发）只有一条有效记录", async () => {
    const ev = await smallEvent(pool);
    const p = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    const body = signupBody(p.characterId, "rogue-combat", "dps");
    const results = await Promise.allSettled([1, 2, 3, 4, 5].map(() => submitSignup(pool, p.userId, ev.id, body)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results.filter((r) => r.status === "rejected"))
      expect((r as PromiseRejectedResult).reason.code).toBe("DUPLICATE_SIGNUP");
    await expectCode(submitSignup(pool, p.userId, ev.id, body), "DUPLICATE_SIGNUP");
    const { rows } = await pool.query("select count(*)::int n from signups where event_id=$1 and user_id=$2", [ev.id, p.userId]);
    expect(rows[0].n).toBe(1);
  });

  it("撤回后可以重新报名（重新进入待审核）", async () => {
    const ev = await smallEvent(pool);
    const p = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    const body = signupBody(p.characterId, "rogue-combat", "dps");
    const s = await submitSignup(pool, p.userId, ev.id, body);
    await reviewSignup(pool, LEADER, s.id, "accept");
    await withdrawSignup(pool, p.userId, s.id);
    const again = await submitSignup(pool, p.userId, ev.id, body);
    expect(again.status).toBe("pending");
  });

  it("区服、阵营、等级不符时给出明确原因", async () => {
    const ev = await smallEvent(pool);
    const horde = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat", faction: "horde" });
    const e1 = await expectCode(submitSignup(pool, horde.userId, ev.id, signupBody(horde.characterId, "rogue-combat", "dps")), "CHARACTER_MISMATCH");
    expect(e1.message).toContain("阵营");
    const other = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat", realm_id: "cn-rp" });
    const e2 = await expectCode(submitSignup(pool, other.userId, ev.id, signupBody(other.characterId, "rogue-combat", "dps")), "CHARACTER_MISMATCH");
    expect(e2.message).toContain("区服");
    const low = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat", level: 55 });
    const e3 = await expectCode(submitSignup(pool, low.userId, ev.id, signupBody(low.characterId, "rogue-combat", "dps")), "CHARACTER_MISMATCH");
    expect(e3.message).toContain("60");
  });

  it("职业-专精-职责映射：潜行者不能报坦克，专精必须属于该职业", async () => {
    const ev = await smallEvent(pool);
    const p = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    await expectCode(submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "rogue-combat", "tank")), "VALIDATION");
    await expectCode(submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "warrior-prot", "tank")), "VALIDATION");
  });

  it("不能用别人的角色报名", async () => {
    const ev = await smallEvent(pool);
    const a = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    const b = await newPlayer(pool, { class_id: "mage", spec_id: "mage-frost" });
    await expectCode(submitSignup(pool, b.userId, ev.id, signupBody(a.characterId, "rogue-combat", "dps")), "FORBIDDEN");
  });

  it("超过截止时间后直接调用报名接口被拒绝；团长仍可审核", async () => {
    const ev = await smallEvent(pool);
    const p = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    const early = await newPlayer(pool, { class_id: "mage", spec_id: "mage-frost" });
    const s = await submitSignup(pool, early.userId, ev.id, signupBody(early.characterId, "mage-frost", "dps"));
    await pool.query("update events set signup_deadline = now() - interval '1 minute' where id=$1", [ev.id]);
    await expectCode(submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "rogue-combat", "dps")), "DEADLINE_PASSED");
    await expectCode(updateSignup(pool, early.userId, s.id, signupBody(early.characterId, "mage-frost", "dps")), "DEADLINE_PASSED");
    const r = await reviewSignup(pool, LEADER, s.id, "accept");
    expect(r.status).toBe("accepted");
  });

  it("「会迟到」必须填写预计到场时间", async () => {
    const ev = await smallEvent(pool);
    const p = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    await expect(submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "rogue-combat", "dps", { attendance: "late" }))).rejects.toThrow();
    const s = await submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "rogue-combat", "dps", { attendance: "late", late_eta: hours(48.3) }));
    expect(s.attendance).toBe("late");
  });

  it("截止前可修改待审核的报名；已录取的报名不能直接修改", async () => {
    const ev = await smallEvent(pool);
    const p = await newPlayer(pool, { class_id: "druid", spec_id: "druid-feral" });
    const s = await submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "druid-feral", "dps"));
    const u = await updateSignup(pool, p.userId, s.id, signupBody(p.characterId, "druid-feral", "tank"));
    expect(u.role).toBe("tank");
    await reviewSignup(pool, LEADER, s.id, "accept");
    await expectCode(updateSignup(pool, p.userId, s.id, signupBody(p.characterId, "druid-resto", "healer")), "INVALID_STATE");
  });

  it("草稿和已取消活动不能报名", async () => {
    const draft = await eventAs(pool, LEADER, {
      title: "草稿团", instance_id: "ubrs", realm_id: "cn-pvp", faction: "alliance", style_id: "pug", loot_id: "roll",
      gather_at: hours(47), start_at: hours(48), signup_deadline: hours(24), max_size: 5, quota_tank: 1, quota_healer: 1, quota_dps: 3,
    });
    const p = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    await expectCode(submitSignup(pool, p.userId, draft.id, signupBody(p.characterId, "rogue-combat", "dps")), "NOT_FOUND");
    const ev = await smallEvent(pool);
    await pool.query("update events set status='cancelled' where id=$1", [ev.id]);
    await expectCode(submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "rogue-combat", "dps")), "EVENT_CLOSED");
  });

  it("被报名引用过的角色删除时改为归档", async () => {
    const ev = await smallEvent(pool);
    const p = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    await submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "rogue-combat", "dps"));
    expect(await removeCharacter(pool, p.userId, p.characterId)).toEqual({ archived: true });
    expect(await listCharacters(pool, p.userId)).toHaveLength(0);
    await expectCode(removeCharacter(pool, PLAYER, p.characterId), "NOT_FOUND"); // 不能删别人的角色
  });
});

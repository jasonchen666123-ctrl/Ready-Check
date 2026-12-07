import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makePool, reset, newPlayer, smallEvent, expectCode, signupBody, LEADER } from "./helpers";
import { submitSignup, reviewSignup, promoteNextFromBench, reorderBench, setGroup, assignRole, withdrawSignup, moveMember } from "@/server/signups";

const pool = makePool();
afterAll(() => pool.end());
beforeEach(() => reset(pool));

async function tankApplicants(eventId: string, n: number) {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const p = await newPlayer(pool, { class_id: "warrior", spec_id: "warrior-prot" });
    const s = await submitSignup(pool, p.userId, eventId, signupBody(p.characterId, "warrior-prot", "tank"));
    ids.push(s.id);
  }
  return ids;
}

describe("名额与并发", () => {
  it("两个请求同时争抢最后一个同职责席位：只有一个成功（重复 15 轮）", async () => {
    for (let round = 0; round < 15; round++) {
      const ev = await smallEvent(pool); // 坦克配额 1
      const [a, b] = await tankApplicants(ev.id, 2);
      const results = await Promise.allSettled([
        reviewSignup(pool, LEADER, a, "accept"),
        reviewSignup(pool, LEADER, b, "accept"),
      ]);
      const ok = results.filter((r) => r.status === "fulfilled");
      const fail = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
      expect(ok).toHaveLength(1);
      expect(fail).toHaveLength(1);
      expect(fail[0].reason.code).toBe("ROLE_FULL");
      const { rows } = await pool.query(
        "select count(*)::int n from signups where event_id=$1 and status='accepted' and role='tank'", [ev.id]);
      expect(rows[0].n).toBe(1);
      // 失败的一方保留原状态
      const { rows: st } = await pool.query("select status from signups where id = any($1::uuid[]) order by status", [[a, b]]);
      expect(st.map((r) => r.status).sort()).toEqual(["accepted", "pending"]);
    }
  });

  it("多人并发争抢总容量最后一席：录取数永不超过上限", async () => {
    const ev = await smallEvent(pool); // 5 人：1T 1H 3D
    const dps: string[] = [];
    for (let i = 0; i < 6; i++) {
      const p = await newPlayer(pool, { class_id: "mage", spec_id: "mage-frost" });
      dps.push((await submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "mage-frost", "dps"))).id);
    }
    const results = await Promise.allSettled(dps.map((id) => reviewSignup(pool, LEADER, id, "accept")));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    const { rows } = await pool.query("select count(*)::int n from signups where event_id=$1 and status='accepted'", [ev.id]);
    expect(rows[0].n).toBe(3);
  });

  it("重复点击录取是幂等的", async () => {
    const ev = await smallEvent(pool);
    const [a] = await tankApplicants(ev.id, 1);
    const r = await Promise.all([1, 2, 3].map(() => reviewSignup(pool, LEADER, a, "accept")));
    expect(r.filter((x) => x.changed)).toHaveLength(1);
    const { rows } = await pool.query("select count(*)::int n from notifications where kind='accepted'");
    expect(rows[0].n).toBe(2); // 种子数据 1 条 + 本次 1 条
  });

  it("替补排序、按顺位补位、撤回后补位", async () => {
    const ev = await smallEvent(pool);
    const [a, b, c] = await tankApplicants(ev.id, 3);
    await reviewSignup(pool, LEADER, a, "accept");
    await reviewSignup(pool, LEADER, b, "bench");
    await reviewSignup(pool, LEADER, c, "bench");
    await reorderBench(pool, LEADER, ev.id, [c, b]);
    await expectCode(promoteNextFromBench(pool, LEADER, ev.id), "INVALID_STATE"); // 坦克已满
    const { rows: u } = await pool.query("select user_id from signups where id=$1", [a]);
    await withdrawSignup(pool, u[0].user_id, a);
    // 团长收到撤回提醒
    const { rows: n } = await pool.query("select count(*)::int n from notifications where user_id=$1 and kind='member_left'", [LEADER]);
    expect(n[0].n).toBe(1);
    const r = await promoteNextFromBench(pool, LEADER, ev.id);
    expect(r.id).toBe(c); // c 被排在第一顺位
    const { rows } = await pool.query("select id, bench_order from signups where event_id=$1 and status='bench'", [ev.id]);
    expect(rows).toEqual([{ id: b, bench_order: 1 }]);
  });

  it("「愿意替补」可被编入正式，正式可降为替补；改派职责需满足配额与专精", async () => {
    const ev = await smallEvent(pool);
    const p = await newPlayer(pool, { class_id: "druid", spec_id: "druid-feral" });
    const s = await submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "druid-feral", "dps", { attendance: "bench_ok" }));
    await reviewSignup(pool, LEADER, s.id, "accept");
    const [t] = await tankApplicants(ev.id, 1);
    await reviewSignup(pool, LEADER, t, "accept");
    await expectCode(assignRole(pool, LEADER, s.id, "tank"), "ROLE_FULL");
    await expectCode(assignRole(pool, LEADER, s.id, "healer"), "VALIDATION"); // 野性不能治疗
    await reviewSignup(pool, LEADER, s.id, "bench");
    const { rows } = await pool.query("select kind from notifications where user_id=$1 order by created_at", [p.userId]);
    expect(rows.map((r) => r.kind)).toEqual(["signup_submitted", "accepted", "benched"]);
  });

  it("分队容量与编号校验、队内上移下移", async () => {
    const ev = await smallEvent(pool, { group_size: 2 });
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const p = await newPlayer(pool, { class_id: "mage", spec_id: "mage-frost" });
      const s = await submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "mage-frost", "dps"));
      await reviewSignup(pool, LEADER, s.id, "accept");
      ids.push(s.id);
    }
    await setGroup(pool, LEADER, ids[0], 1);
    await setGroup(pool, LEADER, ids[1], 1);
    await expectCode(setGroup(pool, LEADER, ids[2], 1), "CAPACITY_FULL");
    await expectCode(setGroup(pool, LEADER, ids[2], 9), "VALIDATION");
    await moveMember(pool, LEADER, ids[1], "up");
    const { rows } = await pool.query(
      "select id from signups where event_id=$1 and group_no=1 order by slot_order", [ev.id]);
    expect(rows.map((r) => r.id)).toEqual([ids[1], ids[0]]);
  });
});

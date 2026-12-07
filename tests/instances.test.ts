import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadDictionary } from "@/server/dictionary";
import { expectCode, makePool, reset, smallEvent } from "./helpers";

const pool = makePool();
beforeAll(() => reset(pool));
afterAll(() => pool.end());

describe("只开放已开放的 10 人及以上团本", () => {
  it("字典只列出深穴、海加尔山巅、奥妮克希亚、黑石塔上层", async () => {
    const d = await loadDictionary(pool);
    expect(d.instances.map((i: { id: string }) => i.id).sort()).toEqual(["barrow", "hyjal", "ony", "ubrs"]);
    expect(d.instances.every((i: { max_size: number }) => i.max_size >= 10)).toBe(true);
  });

  it("后端拒绝在未开放的团本或 5 人副本上建团", async () => {
    const notOpen = await expectCode(smallEvent(pool, { instance_id: "mc" }), "VALIDATION");
    expect(notOpen.message).toContain("还没开放");
    const small = await expectCode(smallEvent(pool, { instance_id: "strat" }), "VALIDATION");
    expect(small.message).toContain("10 人及以上");
  });

  it("找团列表里没有下线副本的活动", async () => {
    const { rows } = await pool.query(
      "select count(*)::int n from events e join instances i on i.id = e.instance_id where not i.active and e.status = 'published'",
    );
    expect(rows[0].n).toBe(0);
  });
});

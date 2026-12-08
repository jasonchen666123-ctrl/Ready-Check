import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { adminStats } from "@/server/admin-stats";
import { makePool, reset } from "./helpers";

let pool: Pool;
beforeAll(async () => { pool = makePool(); await reset(pool); });
afterAll(async () => { await pool.end(); });

describe("管理员运行数据", () => {
  it("各项统计都能算出来，趋势是 14 天", async () => {
    const s = await adminStats(pool);
    expect(s.users.total).toBeGreaterThan(0);
    expect(s.trend).toHaveLength(14);
    expect(s.notifications).not.toBeNull();
    expect(s.system.db_latency_ms).toBeGreaterThanOrEqual(0);
  });
  it("不返回邮箱", async () => {
    const s = await adminStats(pool);
    expect(JSON.stringify(s)).not.toMatch(/@[a-z0-9-]+\.[a-z]/i);
  });
});

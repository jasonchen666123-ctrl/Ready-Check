import { afterAll, describe, expect, it } from "vitest";
import { makePool } from "./helpers";

const pool = makePool();
afterAll(() => pool.end());

describe("部署到 Supabase 时的数据保护", () => {
  it("public 下每张表都开启了 RLS（公开的 anon key 读不到业务数据）", async () => {
    const { rows } = await pool.query(
      "select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity order by 1",
    );
    // 新加的表也要在迁移里 enable row level security
    expect(rows.map((r) => r.relname)).toEqual([]);
  });
});

import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { importItems, parseItemsCsv } from "../scripts/import-items";
import { makePool } from "./helpers";

let pool: Pool;
beforeAll(async () => { pool = makePool(); });
afterAll(async () => { await pool.end(); });

describe("装备资料导入", () => {
  it("读入全部装备，名字里有逗号也不会错位", () => {
    const rows = parseItemsCsv(readFileSync("db/data/forever-items.csv", "utf8"));
    expect(rows.length).toBe(12108);
    expect(rows.find((r) => r.id === 18582)).toMatchObject({ name_en: "The Twin Blades of Azzinoth", item_level: 100, slot: "onehand", quality: "artifact" });
    expect(parseItemsCsv('item_id,name_en,item_level,required_level,quality,category,type,slot,obtainable_db_flag\n1,"Bow, Long",10,5,rare,Weapon,Bows,ranged,0\n')[0])
      .toMatchObject({ id: 1, name_en: "Bow, Long", item_level: 10, obtainable: false });
  });
  it("导入数据库；重复导入按编号覆盖", async () => {
    const rows = parseItemsCsv(readFileSync("db/data/forever-items.csv", "utf8")).slice(0, 50);
    await importItems(pool, rows);
    await importItems(pool, rows.map((r) => (r.id === rows[0].id ? { ...r, item_level: 99 } : r)));
    const { rows: got } = await pool.query("select count(*)::int as n, max(item_level) filter (where id = $1) as lv from items where id = any($2::int[])", [rows[0].id, rows.map((r) => r.id)]);
    expect(got[0]).toEqual({ n: 50, lv: 99 });
  });
});

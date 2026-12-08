/**
 * 「无限」装备资料（物品编号 → 装等）。来源 db/data/forever-items.csv，
 * 打包成 data/forever-items.json 随服务器发布；启动时若数据库里少了就自动补齐。
 * 更新：替换 CSV 后运行 node scripts/items-json.mjs 重新生成 JSON，再部署。
 */
import type { Pool } from "pg";

export type ItemRow = {
  id: number; name_en: string; item_level: number; required_level: number;
  quality: string; category: string; type: string; slot: string; obtainable: boolean;
};

export async function importItems(pool: Pick<Pool, "query">, rows: ItemRow[]) {
  for (let i = 0; i < rows.length; i += 1000) {
    const chunk = rows.slice(i, i + 1000);
    await pool.query(
      `insert into items (id, name_en, item_level, required_level, quality, category, type, slot, obtainable)
       select * from unnest($1::int[], $2::text[], $3::int[], $4::int[], $5::text[], $6::text[], $7::text[], $8::text[], $9::bool[])
       on conflict (id) do update set name_en = excluded.name_en, item_level = excluded.item_level, required_level = excluded.required_level,
         quality = excluded.quality, category = excluded.category, type = excluded.type, slot = excluded.slot,
         obtainable = excluded.obtainable, updated_at = now()`,
      (["id", "name_en", "item_level", "required_level", "quality", "category", "type", "slot", "obtainable"] as const).map((k) => chunk.map((r) => r[k])),
    );
  }
  return rows.length;
}

/** 启动时调用：数据库里的装备比随包数据少，就把随包数据导入（已有的按编号更新） */
export async function ensureItems(pool: Pick<Pool, "query">) {
  const { default: raw } = await import("./data/forever-items.json");
  const rows: ItemRow[] = (raw as unknown as [number, string, number, number, string, string, string, string, boolean][]).map(
    ([id, name_en, item_level, required_level, quality, category, type, slot, obtainable]) => ({ id, name_en, item_level, required_level, quality, category, type, slot, obtainable }),
  );
  const { rows: c } = await pool.query("select count(*)::int as n from items");
  if (c[0].n >= rows.length) return 0;
  const n = await importItems(pool, rows);
  console.log(`[items] 导入装备资料 ${n} 件`);
  return n;
}

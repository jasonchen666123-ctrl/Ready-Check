/**
 * 导入（或更新）装备资料：db/data/forever-items.csv → items 表。
 *   npm run db:items                 用 DATABASE_URL
 *   npm run db:items -- path/to.csv  指定别的文件
 * 已有的物品按编号覆盖，不会删掉表里多出来的物品。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { importItems } from "../src/server/items";
export { importItems };

export function parseItemsCsv(text: string) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
  const head = splitCsv(lines[0]);
  const at = (k: string) => head.indexOf(k);
  return lines.slice(1).map((l) => {
    const c = splitCsv(l);
    return {
      id: Number(c[at("item_id")]), name_en: c[at("name_en")], item_level: Number(c[at("item_level")]),
      required_level: Number(c[at("required_level")] || 0), quality: c[at("quality")], category: c[at("category")],
      type: c[at("type")], slot: c[at("slot")], obtainable: c[at("obtainable_db_flag")] !== "0",
    };
  }).filter((r) => Number.isInteger(r.id) && Number.isInteger(r.item_level));
}

/** 逗号分隔，支持双引号包起来的字段（名字里可能有逗号） */
function splitCsv(line: string): string[] {
  const out: string[] = []; let cur = ""; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out;
}

if (process.argv[1]?.endsWith("import-items.ts")) {
  const file = process.argv[2] ?? path.join(process.cwd(), "db/data/forever-items.csv");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined });
  importItems(pool, parseItemsCsv(readFileSync(file, "utf8")))
    .then((n) => { console.log(`导入 ${n} 件装备`); return pool.end(); })
    .catch((e) => { console.error(e); process.exit(1); });
}

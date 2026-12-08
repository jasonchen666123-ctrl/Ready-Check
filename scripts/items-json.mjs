// 把 db/data/forever-items.csv 转成随服务器发布的 src/server/data/forever-items.json
import { readFileSync, writeFileSync } from "node:fs";
const text = readFileSync("db/data/forever-items.csv", "utf8").replace(/^﻿/, "");
const [head, ...lines] = text.split(/\r?\n/).filter(Boolean);
const split = (l) => { const o = []; let c = "", q = false; for (let i = 0; i < l.length; i++) { const h = l[i]; if (q) { if (h === '"' && l[i + 1] === '"') { c += '"'; i++; } else if (h === '"') q = false; else c += h; } else if (h === '"') q = true; else if (h === ",") { o.push(c); c = ""; } else c += h; } o.push(c); return o; };
const H = split(head); const at = (k) => H.indexOf(k);
const rows = lines.map(split).map((c) => [Number(c[at("item_id")]), c[at("name_en")], Number(c[at("item_level")]), Number(c[at("required_level")] || 0), c[at("quality")], c[at("category")], c[at("type")], c[at("slot")], c[at("obtainable_db_flag")] !== "0"]);
writeFileSync("src/server/data/forever-items.json", JSON.stringify(rows));
console.log(`${rows.length} 件装备`);

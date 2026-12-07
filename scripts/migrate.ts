/**
 * 运行 db/migrations 下的 SQL 迁移（按文件名排序，已执行的跳过）。
 *   npm run db:migrate            执行未执行的迁移
 *   npm run db:migrate -- --reset 清空 public schema 后重新迁移（仅本地开发/测试）
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { loadEnv } from "./env";

export async function migrate(connectionString: string, opts: { reset?: boolean; quiet?: boolean } = {}) {
  const client = new Client({ connectionString, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined });
  await client.connect();
  const log = (...a: unknown[]) => !opts.quiet && console.log(...a);
  try {
    if (opts.reset) {
      log("⚠️  重置数据库 public schema");
      await client.query("drop schema public cascade; create schema public;");
    }
    await client.query(
      "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    const dir = path.join(__dirname, "..", "db", "migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const { rows } = await client.query("select name from schema_migrations");
    const done = new Set(rows.map((r) => r.name));
    for (const f of files) {
      if (done.has(f)) continue;
      log("→", f);
      await client.query("begin");
      try {
        await client.query(readFileSync(path.join(dir, f), "utf8"));
        await client.query("insert into schema_migrations (name) values ($1)", [f]);
        await client.query("commit");
      } catch (e) {
        await client.query("rollback");
        throw e;
      }
    }
    log("✓ 迁移完成");
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  loadEnv();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL 未设置");
  migrate(url, { reset: process.argv.includes("--reset") }).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

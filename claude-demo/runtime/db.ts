/** 浏览器里的 PostgreSQL：运行同一套迁移和示例数据脚本 */
import { PGlite } from "@electric-sql/pglite";
import { setPGlite, Pool } from "../shims/pg";
import { migrate } from "../../scripts/migrate";
import { seed } from "../../scripts/seed";

const DB_NAME = "idb://ready-check-claude-demo";

export async function bootDatabase(progress: (text: string) => void, opts: { fresh?: boolean } = {}) {
  progress("正在下载数据库引擎…");
  const [wasm, data] = await Promise.all([
    fetch("pglite.wasm").then((r) => { if (!r.ok) throw new Error("pglite.wasm " + r.status); return r.arrayBuffer(); }),
    fetch("pglite-data.b64.txt").then(async (r) => {
      if (!r.ok) throw new Error("pglite-data " + r.status);
      const bin = atob((await r.text()).trim());
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return new Blob([u]);
    }),
  ]);
  progress("正在启动数据库…");
  const wasmModule = await WebAssembly.compile(wasm);
  // 每位访客的数据保存在自己浏览器里；无法使用 IndexedDB 时退回内存（刷新后重置）
  let db: PGlite;
  let persistent = true;
  try {
    if (opts.fresh) await deleteDb();
    db = await PGlite.create(DB_NAME, { wasmModule, fsBundle: data, parsers: PARSERS, relaxedDurability: true });
  } catch {
    persistent = false;
    db = await PGlite.create({ wasmModule, fsBundle: data, parsers: PARSERS });
  }
  setPGlite(db);
  progress("正在准备数据表…");
  await migrate("browser", { quiet: true });
  const pool = new Pool();
  const { rows } = await pool.query("select count(*)::int n from profiles");
  if (rows[0].n === 0) {
    progress("正在写入示例团和演示账号…");
    await seed(pool as any, { quiet: true, reputation: true });
  }
  return { db, persistent };
}

async function deleteDb() {
  await new Promise<void>((res) => {
    try {
      const r = indexedDB.deleteDatabase("/pglite/ready-check-claude-demo");
      r.onsuccess = r.onerror = r.onblocked = () => res();
    } catch { res(); }
  });
}

/** 与 node-postgres 一致：int8 / numeric 以字符串返回 */
const PARSERS = { 20: (v: string) => v, 1700: (v: string) => v };

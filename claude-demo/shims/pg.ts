/**
 * pg 的浏览器替身：同一份服务端代码改用浏览器里的 PGlite（WebAssembly 版 PostgreSQL）。
 * 行为对齐 node-postgres：bigint / numeric 返回字符串，rowCount，LISTEN/NOTIFY。
 */
import type { PGlite } from "@electric-sql/pglite";

let db: PGlite | null = null;
export function setPGlite(p: PGlite) { db = p; }
function need() { if (!db) throw new Error("数据库还没准备好"); return db; }

type Result = { rows: any[]; rowCount: number; fields: { name: string }[] };
async function run(text: string, values?: unknown[]): Promise<Result> {
  const d = need();
  if (!values || values.length === 0) {
    // 无参数：走简单查询协议，可以一次执行多条语句（迁移文件）
    const rs = await d.exec(text);
    const last: any = rs[rs.length - 1] ?? { rows: [], fields: [] };
    return { rows: last.rows, rowCount: last.affectedRows || last.rows.length, fields: last.fields };
  }
  const params = values.map((v) => (v instanceof Date ? v.toISOString() : v === undefined ? null : v));
  const r = await d.query<any>(text, params);
  return { rows: r.rows, rowCount: (r as any).affectedRows || r.rows.length, fields: r.fields as any };
}

type Listener = (...a: any[]) => void;
class Emitter {
  private ls = new Map<string, Listener[]>();
  on(e: string, f: Listener) { this.ls.set(e, [...(this.ls.get(e) ?? []), f]); return this; }
  off(e: string, f: Listener) { this.ls.set(e, (this.ls.get(e) ?? []).filter((x) => x !== f)); return this; }
  emit(e: string, ...a: any[]) { for (const f of this.ls.get(e) ?? []) f(...a); }
}

export class Client extends Emitter {
  private unlisten: Array<() => Promise<void>> = [];
  constructor(_opts?: unknown) { super(); }
  async connect() {}
  async query(text: string, values?: unknown[]) {
    const m = /^\s*listen\s+(\w+)\s*;?\s*$/i.exec(text);
    if (m) {
      const off = await need().listen(m[1], (payload) => this.emit("notification", { channel: m[1], payload }));
      this.unlisten.push(off);
      return { rows: [], rowCount: 0, fields: [] };
    }
    return run(text, values);
  }
  release() {}
  async end() { for (const u of this.unlisten) await u().catch(() => {}); this.emit("end"); }
}

export class Pool extends Emitter {
  constructor(_opts?: unknown) { super(); }
  query(text: string, values?: unknown[]) { return run(text, values); }
  async connect() { return new Client(); }
  async end() {}
}

export type PoolClient = Client;
export type QueryResult<T = any> = { rows: T[]; rowCount: number };
export default { Pool, Client };

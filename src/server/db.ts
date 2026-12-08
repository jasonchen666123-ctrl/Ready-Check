import { Pool, type PoolClient } from "pg";

export type Queryable = Pick<Pool, "query"> | PoolClient;

const globalForPg = globalThis as unknown as { __rcPool?: Pool };

export function getPool(): Pool {
  if (!globalForPg.__rcPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL 未设置");
    globalForPg.__rcPool = new Pool({
      connectionString,
      max: Number(process.env.DATABASE_POOL_MAX ?? 10),
      ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
      // 连接到 Supabase 要握手加密，开一次几百毫秒：空闲连接保留 5 分钟，并保持心跳
      idleTimeoutMillis: 5 * 60_000,
      keepAlive: true,
    });
  }
  return globalForPg.__rcPool;
}

/** 在事务中执行 fn。fn 抛错时回滚。 */
export async function withTx<T>(pool: Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

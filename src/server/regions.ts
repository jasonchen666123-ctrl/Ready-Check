import type { Pool } from "pg";
import { AppError } from "./errors";
import type { Queryable } from "./db";
import { tt } from "@/lib/i18n";

/** 大区必须存在且开放 */
export async function assertRegion(db: Queryable, regionId: unknown): Promise<string> {
  if (typeof regionId !== "string" || !regionId) throw new AppError("REGION_REQUIRED", tt("请先选择大区"));
  const { rows } = await db.query("select 1 from regions where id = $1 and active", [regionId]);
  if (!rows[0]) throw new AppError("VALIDATION", tt("大区不存在或未开放"));
  return regionId;
}

/** 保存账号的当前大区。重新登录或换设备时从账号资料读取。 */
export async function setProfileRegion(pool: Pool, userId: string, regionId: unknown) {
  const id = await assertRegion(pool, regionId);
  await pool.query("update profiles set region_id = $2 where id = $1", [userId, id]);
  return { regionId: id };
}

export function requireRegion(regionId: string | null): string {
  if (!regionId) throw new AppError("REGION_REQUIRED", tt("请先选择大区"));
  return regionId;
}

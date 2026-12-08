import { AppError } from "./errors";
import type { Queryable } from "./db";
import { tt } from "@/lib/i18n";

export const isUuid = (s: string) =>
  typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** 锁定活动行（FOR UPDATE）并校验调用者是该活动团长 */
export async function lockEventAsLeader(c: Queryable, eventId: string, userId: string) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows } = await c.query("select * from events where id = $1 for update", [eventId]);
  const ev = rows[0];
  if (!ev) throw new AppError("NOT_FOUND", tt("活动不存在"));
  if (ev.leader_id !== userId) throw new AppError("FORBIDDEN", tt("只有该活动的团长可以执行此操作"));
  return ev;
}

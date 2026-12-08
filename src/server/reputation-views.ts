import type { Queryable } from "./db";
import { AppError } from "./errors";
import { isUuid } from "./guards";
import { tt } from "@/lib/i18n";

/** 参团成员（平台确认）：创建者与本场成员可查看，用于开始/结束活动和标记到场 */
export async function listRaidMembers(db: Queryable, userId: string, eventId: string) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows: ev } = await db.query(
    "select leader_id, started_at, status from events where id=$1",
    [eventId],
  );
  if (!ev[0]) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows } = await db.query(
    `select m.user_id, p.display_name, m.member_role, m.combat_role, m.char_snapshot, m.no_show, m.left_at, m.left_reason,
            m.source, m.joined_at
       from raid_members m join profiles p on p.id = m.user_id where m.event_id=$1
      order by case m.member_role when 'leader' then 0 when 'assistant' then 1 else 2 end, m.joined_at`,
    [eventId],
  );
  const isOrganizer = ev[0].leader_id === userId;
  if (!isOrganizer && !rows.some((r) => r.user_id === userId)) throw new AppError("FORBIDDEN", tt("只有本场成员和创建者可以查看"));
  return { started_at: ev[0].started_at, status: ev[0].status, is_organizer: isOrganizer, members: rows };
}

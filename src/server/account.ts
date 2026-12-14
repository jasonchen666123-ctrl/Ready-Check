import type { Pool } from "pg";
import { tt } from "@/lib/i18n";
import { AppError } from "./errors";

/**
 * 注销账号：删掉登录账号、联系方式、设备、通知、战网绑定和私人设置；
 * 名字改成「已注销玩家」，以前参加过的团和收到的评价保留但不再指向任何人。
 */
export async function deleteAccount(pool: Pool, userId: string, confirm: string) {
  if (confirm !== "DELETE") throw new AppError("VALIDATION", tt("请输入 DELETE 确认注销。"));
  const db = await pool.connect();
  try {
    await db.query("begin");
    const { rows } = await db.query("select deleted_at from profiles where id = $1 for update", [userId]);
    if (!rows[0]) throw new AppError("NOT_FOUND", tt("账号不存在"));
    for (const sql of [
      "delete from push_subscriptions where user_id = $1",
      "delete from notification_settings where user_id = $1",
      "delete from notification_reminders where user_id = $1",
      "delete from notifications where user_id = $1",
      "delete from user_blocks where blocker_id = $1 or blocked_id = $1",
      "delete from conversation_members where user_id = $1",
      "delete from reputation_privacy where user_id = $1",
      "delete from raid_chat_mutes where user_id = $1",
      "delete from bnet_account_characters where user_id = $1",
      "delete from bnet_links where user_id = $1",
      // 没报过名的角色直接删；报过名的留着团本名单，只去掉战网同步信息
      "delete from characters c where c.user_id = $1 and not exists (select 1 from signups s where s.character_id = c.id)",
      "update characters set bnet_synced_at = null, bnet_verified_at = null, bnet_character_key = null where user_id = $1",
    ]) await db.query(sql, [userId]);
    await db.query(
      `update profiles set display_name = $2, deleted_at = now(), calendar_token = null, last_seen_at = null, is_admin = false
        where id = $1`,
      [userId, tt("已注销玩家")],
    );
    await db.query("select rc_delete_auth_user($1)", [userId]);
    await db.query("commit");
  } catch (e) {
    await db.query("rollback").catch(() => {});
    throw e;
  } finally {
    db.release();
  }
  return { ok: true };
}

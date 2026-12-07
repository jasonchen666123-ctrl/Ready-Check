import type { Pool } from "pg";
import { runDueReminders } from "./notifications";
import { settleExpiredReadyChecks } from "./ready-check";
import { deliverPending } from "./push";
import { publishExpiredReviews } from "./reputation";

/**
 * 通知相关的定时任务（建议每分钟一次）：开团提醒、就绪确认超时结算、推送投递与重试、评价到期公开。
 * 多实例部署时用 advisory lock 保证同一时刻只有一个实例在跑；即使重复执行，去重键也会挡住重复通知。
 */
export async function runNotificationJobs(pool: Pool) {
  const c = await pool.connect();
  try {
    const { rows } = await c.query("select pg_try_advisory_lock(424242) ok");
    if (!rows[0].ok) return { skipped: true };
    try {
      const reminders = await runDueReminders(pool);
      const readyChecks = await settleExpiredReadyChecks(pool);
      const reviews = await publishExpiredReviews(pool);
      const push = await deliverPending(pool);
      return { reminders, readyChecks, reviews, push };
    } finally {
      await c.query("select pg_advisory_unlock(424242)");
    }
  } finally {
    c.release();
  }
}

import { getPool } from "./server/db";
import { runNotificationJobs } from "./server/jobs";

if (process.env.NOTIFY_SCHEDULER !== "off" && process.env.DATABASE_URL) {
  const tick = () => runNotificationJobs(getPool()).catch((e) => console.error("[notify jobs]", e));
  setInterval(tick, 30_000).unref?.();
  setTimeout(tick, 5_000);
}

/** 单机 / 常驻进程部署时在进程内每 30 秒跑一次通知任务；Serverless 部署请改用 /api/cron/notifications 并设置 NOTIFY_SCHEDULER=off */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./instrumentation-node");
}

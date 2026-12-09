import { getPool } from "./server/db";
import { runNotificationJobs } from "./server/jobs";
import { blizzardSelfCheck } from "./server/blizzard";
import { registerServerLang, LANG_COOKIE, DEFAULT_LANG, isLang } from "./lib/i18n";
import "./lib/i18n-all";
// Next 的请求上下文：服务端组件、页面渲染、接口都在里面跑；拿当前请求的 cookie 决定界面语言
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external.js");

registerServerLang(() => {
  const store = workUnitAsyncStorage.getStore();
  const jar = store?.cookies ?? store?.userspaceMutableCookies;
  if (!jar) return null; // 不在请求里（后台任务等）：按中文
  const v = jar.get(LANG_COOKIE)?.value;
  return isLang(v) ? v : DEFAULT_LANG;
});

if (process.env.NOTIFY_SCHEDULER !== "off" && process.env.DATABASE_URL) {
  const tick = () => runNotificationJobs(getPool()).catch((e) => console.error("[notify jobs]", e));
  setInterval(tick, 30_000).unref?.();
  setTimeout(tick, 5_000);
}

// 启动后检查暴雪接口账号，结果写进日志
void blizzardSelfCheck();

// 启动后先建好几条数据库连接，部署后的第一个访问者不用等握手
if (process.env.DATABASE_URL) {
  const pool = getPool();
  void Promise.all(Array.from({ length: 4 }, () => pool.query("select 1"))).catch(() => {});
  // 装备资料（算平均装等用）：数据库里少了就补齐
  void import("./server/items").then((m) => m.ensureItems(pool)).catch((e) => console.error("[items] 导入失败:", (e as Error).message));
}

import { authedRoute } from "@/server/http";
import { calendarToken } from "@/server/calendar";

/** 我的日历订阅令牌；POST 更换（旧订阅地址失效） */
export const GET = authedRoute(async ({ pool, session }) => ({ token: await calendarToken(pool, session.id) }));
export const POST = authedRoute(async ({ pool, session }) => ({ token: await calendarToken(pool, session.id, true) }));

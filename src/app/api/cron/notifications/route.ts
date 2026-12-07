import { NextResponse } from "next/server";
import { getPool } from "@/server/db";
import { runNotificationJobs } from "@/server/jobs";

/** 定时任务入口（每分钟）：开团提醒、就绪确认超时、推送投递重试、评价公开。需带 Authorization: Bearer $CRON_SECRET */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await runNotificationJobs(getPool()));
}

import { NextResponse } from "next/server";
import { getPool } from "@/server/db";
import { publishExpiredReviews } from "@/server/reputation";

/** 定时任务：公开评价窗口已结束的双盲评价。需带 Authorization: Bearer $CRON_SECRET */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ published: await publishExpiredReviews(getPool()) });
}

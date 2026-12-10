import { getPool } from "@/server/db";
import { errorResponse } from "@/server/http";
import { feedIcs, pickLang } from "@/server/calendar";

/** 日历订阅：/api/calendar/<令牌>.ics?lang=zh（日历 App 定时拉取，不带登录状态） */
export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  try {
    const { file } = await params;
    const token = file.replace(/\.ics$/i, "");
    const body = await feedIcs(getPool(), token, pickLang(new URL(req.url).searchParams.get("lang")));
    return new Response(body, {
      headers: {
        "content-type": "text/calendar; charset=utf-8",
        "content-disposition": 'inline; filename="readycheck.ics"',
        "cache-control": "private, max-age=300",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}

import { getPool } from "@/server/db";
import { errorResponse } from "@/server/http";
import { getSession } from "@/server/auth";
import { eventIcs, pickLang } from "@/server/calendar";

/** 单个活动加到日历（下载 .ics） */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const session = await getSession().catch(() => null);
    const body = await eventIcs(getPool(), id, pickLang(new URL(req.url).searchParams.get("lang")), session?.id);
    return new Response(body, {
      headers: {
        "content-type": "text/calendar; charset=utf-8",
        "content-disposition": 'attachment; filename="raid.ics"',
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}

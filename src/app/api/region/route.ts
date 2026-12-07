import { NextResponse } from "next/server";
import { getSession, GUEST_REGION_COOKIE } from "@/server/auth";
import { getPool } from "@/server/db";
import { assertRegion, setProfileRegion } from "@/server/regions";
import { errorResponse } from "@/server/http";

/**
 * 选择大区。已登录：写入账号资料（换设备、重新登录都会自动加载）；游客：写入 cookie。
 */
export async function POST(req: Request) {
  try {
    const { region_id } = (await req.json().catch(() => ({}))) as { region_id?: string };
    const session = await getSession();
    const pool = getPool();
    if (session) {
      const r = await setProfileRegion(pool, session.id, region_id);
      return NextResponse.json(r);
    }
    const id = await assertRegion(pool, region_id);
    const res = NextResponse.json({ regionId: id });
    res.cookies.set(GUEST_REGION_COOKIE, id, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}

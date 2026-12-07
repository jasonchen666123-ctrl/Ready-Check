import { NextResponse } from "next/server";
import { authMode, DEMO_COOKIE, supabaseServer } from "@/server/auth";

/** 只退出当前设备；其他设备上的会话不受影响 */
export async function POST() {
  if (authMode() === "supabase") {
    const supabase = await supabaseServer();
    await supabase.auth.signOut({ scope: "local" });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(DEMO_COOKIE);
  return res;
}

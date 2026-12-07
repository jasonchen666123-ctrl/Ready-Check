import { NextResponse } from "next/server";
import { getPool } from "@/server/db";

export const dynamic = "force-dynamic";

/** 部署健康检查：应用在跑、数据库连得上、迁移跑到了哪一版 */
export async function GET() {
  try {
    const { rows } = await getPool().query("select max(name) latest from schema_migrations");
    return NextResponse.json({ ok: true, version: process.env.NEXT_PUBLIC_APP_VERSION ?? "", migration: rows[0]?.latest ?? null });
  } catch (e) {
    return NextResponse.json({ ok: false, error: "database unavailable" }, { status: 503 });
  }
}

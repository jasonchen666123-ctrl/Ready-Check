import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError } from "./errors";
import { getSession, requireSession, type Session, currentRegion } from "./auth";
import { getPool } from "./db";
import { tt } from "@/lib/i18n";

/** 写操作限流：每个账号每分钟最多 N 次（单实例内存实现；多实例部署可换成 Redis） */
const buckets = new Map<string, { n: number; reset: number }>();
const LIMIT = Number(process.env.WRITE_RATE_LIMIT_PER_MIN ?? 60);

function rateLimit(key: string) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { n: 1, reset: now + 60_000 });
    return;
  }
  if (++b.n > LIMIT) throw new AppError("VALIDATION", tt("操作太频繁，请稍后再试"));
}

export function errorResponse(e: unknown) {
  if (e instanceof AppError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
  if (e instanceof ZodError) {
    const first = e.issues[0];
    return NextResponse.json(
      { error: first?.message ? tt(first.message) : tt("输入有误"), code: "VALIDATION", field: first?.path.join(".") },
      { status: 400 },
    );
  }
  console.error(e);
  return NextResponse.json({ error: tt("服务器错误，请稍后重试"), code: "INTERNAL" }, { status: 500 });
}

type Ctx<P> = { params: Promise<P> };

/** 公开读接口（可匿名） */
export function publicRoute<P = Record<string, string>>(
  fn: (args: { req: Request; params: P; session: Session | null; pool: ReturnType<typeof getPool> }) => Promise<unknown>,
) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      const session = await getSession();
      const data = await fn({ req, params: await ctx.params, session, pool: getPool() });
      return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** 需要登录的接口；非 GET 请求做限流 */
export function authedRoute<P = Record<string, string>>(
  fn: (args: { req: Request; params: P; session: Session; pool: ReturnType<typeof getPool> }) => Promise<unknown>,
) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      const session = await requireSession();
      // 大区以账号资料为准；后台关闭的大区视为未选择
      session.regionId = await currentRegion(session);
      if (req.method !== "GET") rateLimit(session.id);
      const data = await fn({ req, params: await ctx.params, session, pool: getPool() });
      return NextResponse.json(data ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new AppError("VALIDATION", tt("请求体不是有效的 JSON"));
  }
}

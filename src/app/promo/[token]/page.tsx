"use client";
import { use, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { ErrorBox } from "@/components/ui";
import { Logo } from "@/components/nav";
import { Spark, Tile } from "@/components/mon";
import { tt } from "@/lib/i18n";

type S = { code: string; active: boolean; total: number; new7: number; active7: number; active30: number; joined: number; days: { day: string; n: number }[] };

/** 推广员自己的数据页：凭链接打开，不用登录，只显示人数 */
export default function PromoStats({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [s, setS] = useState<S | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<S>(`/api/promo-stats/${encodeURIComponent(token)}`).then(setS).catch((e) => setError(e.message)); }, [token]);
  const link = s ? `${typeof location === "undefined" ? "" : location.origin}/signup?ref=${s.code}` : "";
  return (
    <div className="promo-page stack">
      <header className="auth-head"><Logo /><h1>{s ? tt("推广码 {0}", s.code) : tt("推广数据")}</h1></header>
      <ErrorBox error={error} />
      {!s && !error && <p className="muted">{tt("加载中…")}</p>}
      {s && (
        <>
          {!s.active && <p className="notice">{tt("这个推广码已停用，新注册的用户不再计入。")}</p>}
          <section className="mon-grid">
            <Tile value={s.total} label={tt("注册人数")} sub={tt("7 天内新增 {0}", s.new7)} />
            <Tile value={s.active7} label={tt("7 天内活跃")} sub={tt("30 天内活跃 {0}", s.active30)} />
            <Tile value={s.joined} label={tt("报过名的人")} sub={tt("至少报名过一次活动")} />
          </section>
          <section className="panel"><Spark title={tt("每天新注册（近 14 天）")} data={s.days} k="n" /></section>
          <section className="panel stack">
            <div className="section-title" style={{ marginTop: 0 }}>{tt("你的推广链接")}</div>
            <code className="promo-link">{link}</code>
            <p className="small faint">{tt("别人通过这个链接打开网站后 30 天内注册，都会算你的。也可以让他们注册时直接填推广码 {0}。", s.code)}</p>
          </section>
          <p className="small faint">{tt("活跃 = 在这段时间里登录并打开过网站或 App。数据实时更新，刷新页面即可。")}</p>
        </>
      )}
    </div>
  );
}

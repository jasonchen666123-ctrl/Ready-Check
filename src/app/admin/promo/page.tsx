"use client";
import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { api, copyText, toast } from "@/lib/client";
import { Empty, ErrorBox, LocalTime } from "@/components/ui";
import { useSession } from "@/components/session";
import { Tile } from "@/components/mon";
import { tt } from "@/lib/i18n";

type Code = {
  code: string; label: string; note: string | null; active: boolean; stats_token: string; created_at: string;
  total: number; new7: number; active7: number; active30: number; joined: number;
};
type Data = { codes: Code[]; overall: { users: number; referred: number; active7: number } };
type U = { id: string; display_name: string; created_at: string; last_seen_at: string | null; signups: number };

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");

/** 管理员：推广码。每个推广员一个码，看他带来多少人注册、多少人还在用 */
export default function PromoAdmin() {
  const session = useSession();
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ code: "", label: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [users, setUsers] = useState<U[] | null>(null);
  const load = () => api<Data>("/api/admin/promo").then(setD).catch((e) => setError(e.message));
  useEffect(() => { if (session?.isAdmin) load(); }, [session]);
  if (!session?.isAdmin) return <Empty>{tt("需要管理员权限。")}</Empty>;

  const link = (c: string) => `${location.origin}/signup?ref=${encodeURIComponent(c)}`;
  const statsLink = (t: string) => `${location.origin}/promo/${t}`;
  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await api("/api/admin/promo", { body: form });
      toast(tt("推广码已创建"));
      setForm({ code: "", label: "", note: "" });
      load();
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }
  async function patch(code: string, body: Record<string, unknown>, msg: string) {
    try { await api(`/api/admin/promo/${encodeURIComponent(code)}`, { method: "PATCH", body }); toast(msg); load(); }
    catch (err) { setError((err as Error).message); }
  }
  async function showUsers(code: string) {
    if (open === code) return setOpen(null);
    setOpen(code); setUsers(null);
    api<U[]>(`/api/admin/promo/${encodeURIComponent(code)}`).then(setUsers).catch((e) => setError(e.message));
  }
  const copy = async (t: string, msg: string) => { await copyText(t); toast(msg); };

  return (
    <>
      <header className="page-head">
        <div><h1>{tt("推广码")}</h1><p>{tt("给每个推广员一个码。用户通过推广链接打开网站，或注册时填写推广码，就算这个推广员带来的。")}</p></div>
        <div className="row"><button className="btn btn-sm" onClick={load}>{tt("刷新")}</button><Link className="btn btn-sm" href="/admin/monitor">{tt("运行数据")}</Link><Link className="btn btn-sm" href="/admin">{tt("举报与评价审核")}</Link></div>
      </header>
      <ErrorBox error={error} />
      {d && (
        <section className="mon-grid" style={{ marginBottom: 16 }}>
          <Tile value={d.overall.users} label={tt("全部用户")} />
          <Tile value={d.overall.referred} label={tt("通过推广码注册")} sub={tt("占全部用户 {0}", pct(d.overall.referred, d.overall.users))} />
          <Tile value={d.overall.active7} label={tt("全站 7 天内活跃")} />
        </section>
      )}

      <form className="panel stack" onSubmit={create} noValidate>
        <div className="section-title" style={{ marginTop: 0 }}>{tt("新建推广码")}</div>
        <div className="promo-form">
          <label className="field"><span>{tt("推广码")}</span><input className="input" value={form.code} maxLength={20} placeholder="ALEX" onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "") })} /><small>{tt("3–20 位字母、数字、- 或 _")}</small></label>
          <label className="field"><span>{tt("推广员")}</span><input className="input" value={form.label} maxLength={60} onChange={(e) => setForm({ ...form, label: e.target.value })} /><small>{tt("名字或联系方式，只有管理员看得到")}</small></label>
          <label className="field"><span>{tt("备注")}</span><input className="input" value={form.note} maxLength={200} onChange={(e) => setForm({ ...form, note: e.target.value })} /><small>{tt("比如推广渠道、分成方式（可不填）")}</small></label>
        </div>
        <div><button className="btn btn-primary" disabled={busy || form.code.length < 3 || !form.label.trim()}>{tt("创建推广码")}</button></div>
      </form>

      <div className="section-title" style={{ marginTop: 24 }}>{tt("各推广码数据")}</div>
      <p className="small faint">{tt("活跃 = 在这段时间里打开过网站或 App（登录状态）。报过名 = 至少报名过一次活动（没取消）。")}</p>
      {d?.codes.length === 0 && <p className="small muted">{tt("还没有推广码。")}</p>}
      <div className="promo-table-wrap" hidden={!d?.codes.length}>
        <table className="promo-table">
          <thead>
            <tr>
              <th>{tt("推广码")}</th><th className="n">{tt("注册")}</th><th className="n">{tt("7 天新增")}</th>
              <th className="n">{tt("7 天活跃")}</th><th className="n">{tt("30 天活跃")}</th><th className="n">{tt("报过名")}</th><th />
            </tr>
          </thead>
          <tbody>
            {d?.codes.map((c) => (
              <Fragment key={c.code}>
                <tr className={c.active ? "" : "off"}>
                  <td>
                    <b className="promo-code">{c.code}</b>{!c.active && <span className="tag tag-quiet">{tt("已停用")}</span>}
                    <div className="small">{c.label}</div>
                    {c.note && <div className="small faint">{c.note}</div>}
                  </td>
                  <td className="n num">{c.total}</td>
                  <td className="n num">{c.new7}</td>
                  <td className="n num">{c.active7}<span className="small faint"> {pct(c.active7, c.total)}</span></td>
                  <td className="n num">{c.active30}<span className="small faint"> {pct(c.active30, c.total)}</span></td>
                  <td className="n num">{c.joined}<span className="small faint"> {pct(c.joined, c.total)}</span></td>
                  <td className="acts">
                    <button className="btn btn-sm" onClick={() => copy(link(c.code), tt("推广链接已复制"))}>{tt("复制推广链接")}</button>
                    <button className="btn btn-sm" onClick={() => copy(statsLink(c.stats_token), tt("数据链接已复制，发给推广员就能看自己的数据"))}>{tt("复制数据链接")}</button>
                    <button className="btn btn-sm btn-ghost" onClick={() => showUsers(c.code)} aria-expanded={open === c.code}>{open === c.code ? tt("收起") : tt("查看用户")}</button>
                    <button className="btn btn-sm btn-ghost" onClick={() => patch(c.code, { active: !c.active }, c.active ? tt("已停用，新注册不再计入") : tt("已启用"))}>{c.active ? tt("停用") : tt("启用")}</button>
                    <button className="btn btn-sm btn-ghost" onClick={() => patch(c.code, { rotateToken: true }, tt("数据链接已更换，旧链接失效"))}>{tt("更换数据链接")}</button>
                  </td>
                </tr>
                {open === c.code && (
                  <tr className="promo-users">
                    <td colSpan={7}>
                      {!users ? <p className="small muted">{tt("加载中…")}</p> : users.length === 0 ? <p className="small muted">{tt("还没有人用这个码注册。")}</p> : (
                        <table>
                          <thead><tr><th>{tt("昵称")}</th><th>{tt("注册时间")}</th><th>{tt("最近活跃")}</th><th className="n">{tt("报名次数")}</th></tr></thead>
                          <tbody>
                            {users.map((u) => (
                              <tr key={u.id}>
                                <td><Link href={`/players/${u.id}`}>{u.display_name}</Link></td>
                                <td><LocalTime value={u.created_at} showTz={false} /></td>
                                <td>{u.last_seen_at ? <LocalTime value={u.last_seen_at} showTz={false} /> : <span className="faint">–</span>}</td>
                                <td className="n num">{u.signups}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

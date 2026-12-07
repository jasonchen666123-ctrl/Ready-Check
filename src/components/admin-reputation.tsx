"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, toast } from "@/lib/client";
import { LocalTime } from "./ui";
import { FLAG_LABEL, Stars, TagChip, useReviewTags } from "./reputation";

const SETTING_LABEL: Record<string, string> = {
  review_window_days: "评价窗口（天）", bayes_m: "贝叶斯 m（最低可信评价数）", bayes_default_c: "无数据时的平均分 C",
  no_show_grace_minutes: "未到场可标记时长（分钟）", start_early_minutes: "最早提前开始（分钟）",
  min_duration_minutes: "过短活动阈值（分钟）", pair_repeat_events: "互刷检测：场次阈值", pair_repeat_days: "互刷检测：窗口（天）",
};

/** 评价审核：举报/申诉 + 风控标记。后台显示评价者身份，前台不显示 */
export function ReviewModeration() {
  const [q, setQ] = useState<{ reports: any[]; flagged: any[] } | null>(null);
  const tags = useReviewTags();
  const load = () => api("/api/admin/reviews").then(setQ).catch((e) => toast(e.message, true));
  useEffect(() => { load(); }, []);
  const act = async (id: string, action: string) => {
    const note = action === "invalidate" ? prompt("处理说明（会告知举报人）", "") : "";
    if (note === null) return;
    try {
      await api(`/api/admin/reviews/${id}`, { body: { action, note } });
      toast({ invalidate: "已判定无效，不再计分", restore: "已恢复", keep: "已核实保留" }[action] ?? "已处理");
      load();
    } catch (e) { toast((e as Error).message, true); }
  };
  const row = (r: any, extra?: React.ReactNode) => (
    <div key={(r.report_id ?? "") + r.id} className="stack" style={{ gap: 6, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
      <div className="spread small">
        <span><Stars value={r.rating} /> <b>{r.reviewer_name}</b> → <Link href={`/players/${r.reviewee_id}`}>{r.reviewee_name}</Link>（{r.reviewee_kind === "leader" ? "团长" : "团员"}）</span>
        <span className="faint"><Link href={`/raids/${r.event_id}`}>{r.event_title}</Link> · <LocalTime value={r.created_at} showTz={false} /></span>
      </div>
      {r.tag_ids?.length > 0 && <div className="chips">{r.tag_ids.map((t: string) => <TagChip key={t} id={t} tag={tags[t]} />)}</div>}
      {r.comment && <p className="small" style={{ margin: 0 }}>{r.comment}</p>}
      {r.flags?.length > 0 && <p className="small" style={{ color: "var(--gold)", margin: 0 }}>风控：{r.flags.map((f: string) => FLAG_LABEL[f] ?? f).join("、")}</p>}
      {extra}
      <div className="row">
        {r.status !== "invalid"
          ? <button className="btn btn-sm btn-danger" onClick={() => act(r.id, "invalidate")}>判定无效</button>
          : <button className="btn btn-sm" onClick={() => act(r.id, "restore")}>恢复</button>}
        <button className="btn btn-sm btn-ghost" onClick={() => act(r.id, "keep")}>核实无误，保留</button>
        <span className="small faint">状态：{{ pending: "双盲中", published: "已公开", invalid: "已判定无效" }[r.status as "pending"]}</span>
      </div>
    </div>
  );
  return (
    <section className="panel stack">
      <div className="section-title">评价举报与申诉 <span className="small muted num">{q?.reports.length ?? 0}</span></div>
      {q?.reports.length === 0 && <p className="small muted">没有待处理的举报或申诉。</p>}
      {q?.reports.map((r) => row(r, <p className="small" style={{ margin: 0 }}><b>{r.kind === "appeal" ? "申诉" : "举报"}</b>（{r.reporter_name}）：{r.reason}</p>))}
      <div className="section-title" style={{ marginTop: 10 }}>风控标记 <span className="small muted num">{q?.flagged.length ?? 0}</span></div>
      {q?.flagged.length === 0 && <p className="small muted">没有被标记的评价。</p>}
      {q?.flagged.map((r) => row(r))}
    </section>
  );
}

export function TagAdmin() {
  const [list, setList] = useState<any[]>([]);
  const [n, setN] = useState({ id: "", target: "member", category: "general", polarity: "positive", name_zh: "", name_en: "" });
  const load = () => api("/api/admin/review-tags").then(setList).catch(() => {});
  useEffect(() => { load(); }, []);
  const patch = async (id: string, body: object) => {
    try { await api(`/api/admin/review-tags/${id}`, { method: "PATCH", body }); load(); } catch (e) { toast((e as Error).message, true); }
  };
  const create = async () => {
    try { await api("/api/admin/review-tags", { body: n }); toast("已新增标签"); setN({ ...n, id: "", name_zh: "", name_en: "" }); load(); }
    catch (e) { toast((e as Error).message, true); }
  };
  return (
    <section className="panel stack">
      <div className="section-title">评价标签</div>
      <div className="chips">
        {list.map((t) => (
          <button key={t.id} className={`rtag ${t.polarity === "improve" ? "rtag-improve" : ""}`} aria-pressed={t.active}
            title={`${t.target}/${t.category} · ${t.name_en} · 点击${t.active ? "停用" : "启用"}`} onClick={() => patch(t.id, { active: !t.active })}>
            {t.name_zh}{!t.active && "（已停用）"}
          </button>
        ))}
      </div>
      <div className="grid2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))" }}>
        <input className="input" placeholder="id，如 g_callouts" value={n.id} onChange={(e) => setN({ ...n, id: e.target.value })} />
        <select className="input" value={n.target} onChange={(e) => setN({ ...n, target: e.target.value, category: e.target.value === "leader" ? "leader" : "general" })}>
          <option value="member">团员标签</option><option value="leader">团长标签</option>
        </select>
        <select className="input" value={n.category} disabled={n.target === "leader"} onChange={(e) => setN({ ...n, category: e.target.value })}>
          {n.target === "leader" ? <option value="leader">团长</option> : <>
            <option value="general">通用</option><option value="dps">DPS</option><option value="healer">治疗</option><option value="tank">坦克</option></>}
        </select>
        <select className="input" value={n.polarity} onChange={(e) => setN({ ...n, polarity: e.target.value })}>
          <option value="positive">正面</option><option value="improve">待改善</option>
        </select>
        <input className="input" placeholder="中文名" value={n.name_zh} onChange={(e) => setN({ ...n, name_zh: e.target.value })} />
        <input className="input" placeholder="English name" value={n.name_en} onChange={(e) => setN({ ...n, name_en: e.target.value })} />
      </div>
      <div><button className="btn btn-sm" onClick={create}>新增标签</button></div>
    </section>
  );
}

export function ReputationSettingsAdmin() {
  const [s, setS] = useState<Record<string, number> | null>(null);
  useEffect(() => { api("/api/admin/reputation-settings").then(setS).catch(() => {}); }, []);
  if (!s) return null;
  const save = async () => {
    try { setS(await api("/api/admin/reputation-settings", { method: "PUT", body: s })); toast("参数已保存"); }
    catch (e) { toast((e as Error).message, true); }
  };
  return (
    <section className="panel stack">
      <div className="section-title">信用参数</div>
      <div className="grid2">
        {Object.keys(SETTING_LABEL).map((k) => (
          <label key={k} className="field"><span>{SETTING_LABEL[k]}</span>
            <input className="input num" type="number" step="0.1" value={s[k] ?? ""} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} />
          </label>
        ))}
      </div>
      <p className="small faint">默认排序使用贝叶斯加权分：(v × R + m × C) / (v + m)，C 为平台同类玩家平均分。</p>
      <div><button className="btn btn-sm" onClick={save}>保存参数</button></div>
    </section>
  );
}

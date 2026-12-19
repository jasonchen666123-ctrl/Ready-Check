"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { api, copyText, lookup, toast, useDictionary } from "@/lib/client";
import { ATTENDANCES, ATTENDANCE_LABEL, ROLE_LABEL, STATUS_LABEL, eventPhase, type Role, type RosterSnapshot, type SignupStatus } from "@/lib/constants";
import { formatEventHeader, formatRosterForDiscord } from "@/lib/discord";
import { AttendanceTag, ClassName, Empty, ErrorBox, LocalTime, PhaseTag, Seats, StatusTag } from "@/components/ui";
import { RosterView } from "@/components/roster-view";
import { EventForm } from "@/components/event-form";
import { useSession } from "@/components/session";
import { PlayerLink, RepLine, useReviewTags, type RepSummary } from "@/components/reputation";
import { RaidLifecycle } from "@/components/raid-lifecycle";
import { Board, Composer, EventPicker } from "./board";
import { nm, tr, tt } from "@/lib/i18n";
import { lang, isZh } from "@/lib/i18n";
import { tj } from "@/lib/i18n";
import { CharHover } from "@/components/char-hover";

type Tab = "board" | "compose" | "review" | "arrange" | "publish" | "run" | "settings" | "log";
const TABS: [Tab, string][] = tr([["board", "报名表"], ["compose", "编组"], ["review", "审核列表"], ["arrange", "替补与顺序"], ["publish", "发布名单"], ["run", "开团与评价"], ["settings", "活动设置"], ["log", "记录"]]);

export default function Page() {
  return <Suspense><Workbench /></Suspense>;
}

function Workbench() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const session = useSession();
  const dict = useDictionary();
  const L = lookup(dict);
  const [tab, setTab] = useState<Tab>((search.get("tab") as Tab) || "board");
  const [ev, setEv] = useState<any>(null);
  const [published, setPublished] = useState<{ version: number; published_at: string; snapshot: RosterSnapshot } | null>(null);
  const [signups, setSignups] = useState<any[]>([]);
  const [draft, setDraft] = useState<RosterSnapshot | null>(null);
  const [log, setLog] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [d, s, r] = await Promise.all([
        api(`/api/events/${id}`),
        api(`/api/events/${id}/signups`),
        api(`/api/events/${id}/roster/draft`),
      ]);
      if (!d.isLeader) throw new Error(tt("只有该活动的团长可以管理"));
      setEv(d.event); setPublished(d.roster); setSignups(s); setDraft(r); setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => { if (session) reload(); }, [session, reload]);
  useEffect(() => { if (tab === "log" && ev) api(`/api/events/${id}/audit`).then(setLog).catch(() => {}); }, [tab, ev, id]);

  /** 所有写操作：失败时显示原因（含并发冲突），成功后刷新 */
  const act = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) toast(ok);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(null);
      await reload();
    }
  };

  if (!session) return <Empty action={<Link className="btn btn-primary" href={`/login?next=/leader/raids/${id}`}>{tt("登录")}</Link>}>{tt("请先登录。")}</Empty>;
  if (error && !ev) return <Empty action={<Link className="btn" href="/my/events">{tt("回到我的活动")}</Link>}>{error}</Empty>;
  if (!ev) return <p className="muted">{tt("加载中…")}</p>;

  const phase = eventPhase(ev);
  const go = (k: Tab) => { setTab(k); router.replace(`/leader/raids/${id}?tab=${k}`); };
  const accepted = ev.accepted_tank + ev.accepted_healer + ev.accepted_dps;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{tt("团长工具")}</h1>
          <p className="sub">{tt("审核报名、排正式与替补，然后发布名单。")}</p>
        </div>
        <div className="row">
          {phase !== "draft" && <Link className="btn" href={`/raids/${ev.id}`}>{tt("公开页面")}</Link>}
          <Link className="btn btn-primary" href="/leader/raids/new">{tt("建团")}</Link>
        </div>
      </header>
      <EventPicker currentId={ev.id} />
      {search.get("created") && <div className="notice ok" style={{ marginBottom: 12 }}>{tt("活动已发布。复制链接分享到 Discord，玩家就能报名了。")}</div>}
      {phase === "draft" && <div className="notice" style={{ marginBottom: 12 }}>{tt("这是草稿，只有你能看到。在「活动设置」里发布。")}</div>}

      <div className="tabs lbtabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => go(k)}>
            {label}{k === "board" && <span className="num"> · {accepted}/{ev.max_size}</span>}{k === "review" && signups.filter((s) => s.status === "pending").length > 0 && ` (${signups.filter((s) => s.status === "pending").length})`}
          </button>
        ))}
      </div>

      {tab === "board" && <Board ev={ev} signups={signups} dict={dict} act={act} busy={busy} onEdit={() => go("settings")} onCompose={() => go("compose")} />}
      {tab === "compose" && <Composer ev={ev} signups={signups} dict={dict} act={act} busy={busy} onBoard={() => go("board")} onPublish={() => go("publish")} />}
      {tab === "review" && <Review ev={ev} signups={signups} dict={dict} act={act} busy={busy} accepted={accepted} />}
      {tab === "arrange" && <Arrange ev={ev} signups={signups} dict={dict} act={act} busy={busy} />}
      {tab === "publish" && draft && (
        <PublishTab ev={ev} draft={draft} published={published} dict={dict} busy={busy}
          onPublish={() => act("publish", async () => {
            const r = await api<{ discord?: { ok: boolean; error?: string } | null }>(`/api/events/${id}/roster/publish`, { method: "POST" });
            if (r?.discord?.ok) toast(tt("名单已同步发到 Discord 频道"));
            else if (r?.discord && !r.discord.ok) toast(tt("名单已发布，但发到 Discord 失败：{0}", r.discord.error ?? ""));
            return r;
          }, published ? tt("名单新版本已发布") : tt("名单已发布"))} />
      )}
      {tab === "run" && <RaidLifecycle ev={ev} signups={signups} dict={dict} act={act} busy={busy} />}
      {tab === "settings" && <Settings ev={ev} act={act} reload={reload} />}
      {tab === "log" && (
        <div className="panel list">
          {log.length === 0 && <p className="muted">{tt("暂无记录。")}</p>}
          {log.map((l, i) => (
            <div key={i} className="spread small"><span>{l.actor ?? tt("系统")}{tt("：")}{ACTION_LABEL[l.action] ?? l.action}</span><span className="faint"><LocalTime value={l.created_at} /></span></div>
          ))}
        </div>
      )}
    </>
  );
}

const ACTION_LABEL: Record<string, string> = tr({
  "event.create": "创建活动", "event.update": "编辑活动", "event.reschedule": "调整时间", "event.publish": "发布活动",
  "event.cancel": "取消活动", "signup.create": "提交报名", "signup.update": "修改报名", "signup.withdraw": "撤回报名",
  "signup.accept": "录取", "signup.bench": "放入替补", "signup.reject": "拒绝", "signup.assign_role": "改派职责",
  "signup.group": "调整分队", "bench.reorder": "调整替补顺序", "roster.publish": "发布名单",
  "event.start": "开始活动", "event.end": "结束活动", "member.no_show": "标记未到场", "member.present": "恢复到场",
  "event.set_commander": "更换实际指挥", "event.set_assistant": "设置副团长",
  "admin.hide": "管理员隐藏活动", "admin.unhide": "管理员恢复活动", "admin.dismiss": "管理员驳回举报",
});

type ActFn = (key: string, fn: () => Promise<unknown>, ok?: string) => Promise<void>;

function Review({ ev, signups, dict, act, busy, accepted }: { ev: any; signups: any[]; dict: any; act: ActFn; busy: string | null; accepted: number }) {
  const L = lookup(dict);
  const [status, setStatus] = useState<SignupStatus>("pending");
  const [f, setF] = useState({ class: "", role: "", spec: "", attendance: "" });
  const rtags = useReviewTags();
  const [rf, setRf] = useState({ minScore: "", minCount: "", minRaids: "", tag: "", visibility: "", newbie: "", sort: "time" });
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const s of signups) c[s.status] = (c[s.status] ?? 0) + 1;
    return c;
  }, [signups]);
  const classDist = useMemo(() => {
    const c: Record<string, number> = {};
    for (const s of signups.filter((x) => x.status === "accepted")) c[s.char_snapshot.class_id] = (c[s.char_snapshot.class_id] ?? 0) + 1;
    return c;
  }, [signups]);
  // 信用只作参考：筛选与排序在团长自己的申请者列表内进行，不会自动拒绝任何人
  const rep = (s: any) => s.member_rep as RepSummary | null;
  const shown = (s: any) => { const r = rep(s); return r && r.visibility !== "hidden" ? r : null; };
  const rows = signups.filter((s) => {
    const r = shown(s);
    if (!(s.status === status && (!f.class || s.char_snapshot.class_id === f.class) && (!f.role || s.role === f.role) &&
      (!f.spec || s.spec_id === f.spec) && (!f.attendance || s.attendance === f.attendance))) return false;
    if (rf.visibility === "public" && !r) return false;
    if (rf.visibility === "hidden" && r) return false;
    if (rf.newbie === "yes" && !(r && r.is_new)) return false;
    if (rf.newbie === "no" && !(r && !r.is_new)) return false;
    if (rf.minScore && !(r && r.avg != null && r.avg >= Number(rf.minScore))) return false;
    if (rf.minCount && !(r && r.count >= Number(rf.minCount))) return false;
    if (rf.minRaids && !(r && r.raids >= Number(rf.minRaids))) return false;
    if (rf.tag && !(r && r.top_tags.some((t) => t.id === rf.tag))) return false;
    return true;
  }).sort((a, b) => {
    if (rf.sort === "time") return 0;
    const ra = shown(a), rb = shown(b);
    const key = (r: any) => !r ? -1 : rf.sort === "score" ? r.weighted : rf.sort === "count" ? r.count : r.raids;
    return key(rb) - key(ra);
  });

  const review = (s: any, action: "accept" | "bench" | "reject") => {
    let reason: string | undefined;
    if (action === "reject") {
      const r = prompt(tt("拒绝说明（可选，只有对方能看到）"), "");
      if (r === null) return;
      reason = r;
    }
    const label = { accept: tt("已录取"), bench: tt("已放入替补"), reject: tt("已拒绝") }[action];
    return act(`${s.id}:${action}`, () => api(`/api/signups/${s.id}/review`, { body: { action, reason } }), `${s.char_snapshot.name} ${label}`);
  };

  return (
    <div className="two-col">
      <div className="stack">
        <div className="chips" role="group" aria-label={tt("审核状态")}>
          {(["pending", "accepted", "bench", "rejected", "withdrawn"] as SignupStatus[]).map((st) => (
            <button key={st} className="chip" aria-pressed={status === st} onClick={() => setStatus(st)}>
              {st === "pending" ? tt("待审") : STATUS_LABEL[st]} {counts[st] ?? 0}
            </button>
          ))}
        </div>
        <div className="grid2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))" }}>
          <select className="input" value={f.class} onChange={(e) => setF({ ...f, class: e.target.value, spec: "" })} aria-label={tt("职业")}>
            <option value="">{tt("全部职业")}</option>{dict?.classes.map((c: any) => <option key={c.id} value={c.id}>{nm(c)}</option>)}
          </select>
          <select className="input" value={f.spec} onChange={(e) => setF({ ...f, spec: e.target.value })} aria-label={tt("专精")}>
            <option value="">{tt("全部专精")}</option>
            {dict?.specs.filter((s: any) => !f.class || s.class_id === f.class).map((s: any) => <option key={s.id} value={s.id}>{nm(s)}{isZh() ? "" : " "}{nm(L.cls[s.class_id])}</option>)}
          </select>
          <select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} aria-label={tt("职责")}>
            <option value="">{tt("全部职责")}</option>{(["tank", "healer", "dps"] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
          <select className="input" value={f.attendance} onChange={(e) => setF({ ...f, attendance: e.target.value })} aria-label={tt("出勤意向")}>
            <option value="">{tt("全部意向")}</option>{ATTENDANCES.map((a) => <option key={a} value={a}>{ATTENDANCE_LABEL[a]}</option>)}
          </select>
        </div>
        <details className="panel panel-tight">
          <summary className="small">{tt("按团员信用筛选和排序")}</summary>
          <div className="grid2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", marginTop: 8 }}>
            <select className="input" value={rf.sort} onChange={(e) => setRf({ ...rf, sort: e.target.value })} aria-label={tt("排序")}>
              <option value="time">{tt("按申请时间")}</option><option value="score">{tt("按综合评分（加权）")}</option>
              <option value="count">{tt("按评价数量")}</option><option value="raids">{tt("按参团次数")}</option>
            </select>
            <select className="input" value={rf.minScore} onChange={(e) => setRf({ ...rf, minScore: e.target.value })} aria-label={tt("最低星级")}>
              <option value="">{tt("最低星级不限")}</option><option value="4.5">{tt("4.5 星以上")}</option><option value="4">{tt("4 星以上")}</option><option value="3">{tt("3 星以上")}</option>
            </select>
            <select className="input" value={rf.minCount} onChange={(e) => setRf({ ...rf, minCount: e.target.value })} aria-label={tt("最低评价数")}>
              <option value="">{tt("评价数不限")}</option><option value="3">{tt("3 条以上")}</option><option value="10">{tt("10 条以上")}</option>
            </select>
            <select className="input" value={rf.minRaids} onChange={(e) => setRf({ ...rf, minRaids: e.target.value })} aria-label={tt("参团次数")}>
              <option value="">{tt("参团次数不限")}</option><option value="3">{tt("3 次以上")}</option><option value="10">{tt("10 次以上")}</option>
            </select>
            <select className="input" value={rf.visibility} onChange={(e) => setRf({ ...rf, visibility: e.target.value })} aria-label={tt("评分公开")}>
              <option value="">{tt("公开与否不限")}</option><option value="public">{tt("已公开评分")}</option><option value="hidden">{tt("未公开评分")}</option>
            </select>
            <select className="input" value={rf.newbie} onChange={(e) => setRf({ ...rf, newbie: e.target.value })} aria-label={tt("新玩家")}>
              <option value="">{tt("新老玩家不限")}</option><option value="yes">{tt("只看新玩家")}</option><option value="no">{tt("排除新玩家")}</option>
            </select>
            <select className="input" value={rf.tag} onChange={(e) => setRf({ ...rf, tag: e.target.value })} aria-label={tt("评价标签")}>
              <option value="">{tt("代表标签不限")}</option>
              {Object.values(rtags).filter((t) => t.target === "member" && t.polarity === "positive").map((t) => <option key={t.id} value={t.id}>{nm(t)}</option>)}
            </select>
          </div>
          <p className="small faint" style={{ marginTop: 6 }}>{tt("评分只作参考，系统不会按分数自动拒绝，是否录取由你决定。评分未公开的玩家不参与分数筛选。")}</p>
        </details>
        {rows.length === 0 && <div className="empty">{status === "pending" ? tt("没有待审核的报名。") : tt("这里还没有人。")}</div>}
        <div className="stack">
          {rows.map((s) => (
            <div key={s.id} className="panel panel-tight stack" style={{ gap: 8 }}>
              <div className="spread">
                <div>
                  <b><CharHover characterId={s.character_id} synced={!!s.bnet_synced_at} verified={!!s.bnet_verified_at}>{s.char_snapshot.name}</CharHover></b> <ClassName dict={dict} classId={s.char_snapshot.class_id} specId={s.spec_id} />
                  <span className="small muted"> {s.char_snapshot.level}{" "}{tt("级 ·")}{" "}{nm(L.realm[s.char_snapshot.realm_id])}{s.bnet_item_level ? tt(" · 装备等级 {0}", s.bnet_item_level) : ""}</span>
                  <div className="small"><PlayerLink id={s.user_id} name={tt("{0} 的信用主页", s.display_name)} /></div>
                </div>
                <StatusTag status={s.status} />
              </div>
              <RepLine rep={s.member_rep} kind="member" tags={rtags} />
              <div className="row small">
                <span className={`role-${s.role}`} style={{ color: "var(--c)", fontWeight: 600 }}>{ROLE_LABEL[s.role as Role]}</span>
                {s.alt_role && <span className="muted">{tt("备用")}{" "}{ROLE_LABEL[s.alt_role as Role]}</span>}
                <AttendanceTag value={s.attendance} />
                {s.late_eta && <span className="muted">{tt("预计")}{" "}<LocalTime value={s.late_eta} withDate={false} />{" "}{tt("到")}</span>}
                {s.status === "bench" && <span className="muted">{tt("替补 #")}{s.bench_order}</span>}
                <span className="faint">{tt("申请于")}{" "}<LocalTime value={s.created_at} showTz={false} /></span>
              </div>
              {(s.experience || s.progress) && <p className="small muted">{[s.experience && tt("经验：{0}", s.experience), s.progress && tt("开门：{0}", s.progress)].filter(Boolean).join(tt("；"))}</p>}
              {s.private_note && <p className="small" style={{ borderLeft: "2px solid var(--gold)", paddingLeft: 8 }}>{s.private_note}</p>}
              {s.status === "rejected" && s.reject_reason && <p className="small faint">{tt("拒绝说明：")}{s.reject_reason}</p>}
              {s.status !== "withdrawn" && ev.status === "published" && (
                <div className="row">
                  {s.status !== "accepted" && <button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => review(s, "accept")}>{s.status === "bench" ? tt("补位录取") : tt("录取")}</button>}
                  {s.status !== "bench" && <button className="btn btn-sm" disabled={!!busy} onClick={() => review(s, "bench")}>{s.status === "accepted" ? tt("降为替补") : tt("放替补")}</button>}
                  {s.status !== "rejected" && <button className="btn btn-sm btn-danger" disabled={!!busy} onClick={() => review(s, "reject")}>{s.status === "accepted" ? tt("移出名单") : tt("拒绝")}</button>}
                  <RolePicker s={s} dict={dict} act={act} />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <aside className="stack">
        <section className="panel">
          <div className="section-title">{tt("已录取")}{" "}<span className="num muted small">{accepted}/{ev.max_size}</span></div>
          <Seats ev={ev} />
        </section>
        <section className="panel">
          <div className="section-title">{tt("职业分布")}</div>
          {Object.keys(classDist).length === 0 && <p className="small muted">{tt("还没有录取成员。")}</p>}
          <div className="stack" style={{ gap: 4 }}>
            {dict?.classes.filter((c: any) => classDist[c.id]).map((c: any) => (
              <div key={c.id} className="spread small"><span style={{ color: c.color, fontWeight: 600 }}>{nm(c)}</span><span className="num">{classDist[c.id]}</span></div>
            ))}
          </div>
        </section>
        {phase(ev) === "closed" && <div className="notice small">{tt("报名已截止。你仍可以继续审核、补位和发布名单。")}</div>}
      </aside>
    </div>
  );
}
const phase = eventPhase;

function RolePicker({ s, dict, act }: { s: any; dict: any; act: ActFn }) {
  const spec = dict?.specs.find((x: any) => x.id === s.spec_id);
  const roles: Role[] = spec?.roles ?? [];
  if (roles.length < 2) return null;
  return (
    <select className="input" style={{ width: "auto", minHeight: 32, padding: "4px 8px", fontSize: 13 }} value={s.role} aria-label={tt("改派职责")}
      onChange={(e) => act(`${s.id}:role`, () => api(`/api/signups/${s.id}/role`, { body: { role: e.target.value } }), tt("职责已改派"))}>
      {roles.map((r) => <option key={r} value={r}>{tt("改派为")}{ROLE_LABEL[r]}</option>)}
    </select>
  );
}

function Arrange({ ev, signups, dict, act, busy }: { ev: any; signups: any[]; dict: any; act: ActFn; busy: string | null }) {
  const groups = Math.ceil(ev.max_size / ev.group_size);
  const members = signups.filter((s) => s.status === "accepted").sort((a, b) => (a.group_no ?? 99) - (b.group_no ?? 99) || a.slot_order - b.slot_order);
  const bench = signups.filter((s) => s.status === "bench").sort((a, b) => a.bench_order - b.bench_order);
  const moveBench = (i: number, d: -1 | 1) => {
    const ids = bench.map((b) => b.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    return act("bench", () => api(`/api/events/${ev.id}/bench/reorder`, { body: { ids } }));
  };
  return (
    <div className="two-col">
      <section className="panel stack">
        <div className="section-title">{tt("正式成员（{0}/{1}），每队 {2} 人", members.length, ev.max_size, ev.group_size)}</div>
        {(["tank", "healer", "dps"] as Role[]).map((role) => {
          const list = members.filter((m) => m.role === role);
          return (
            <div key={role} className="roster-group">
              <h4>{ROLE_LABEL[role]}{tt("（")}{list.length}/{ev[`quota_${role}`]}{tt("）")}</h4>
              {list.length === 0 && <p className="small faint">{tt("空缺")}</p>}
              {list.map((m) => (
                <div key={m.id} className={`member role-${role}`} style={{ flexWrap: "wrap" }}>
                  <span className="r" aria-hidden />
                  <span className="name"><CharHover characterId={m.character_id} synced={!!m.bnet_synced_at} verified={!!m.bnet_verified_at}>{m.char_snapshot.name}</CharHover></span>
                  <ClassName dict={dict} classId={m.char_snapshot.class_id} specId={m.spec_id} />
                  <span className="row" style={{ marginLeft: "auto", gap: 4 }}>
                    <select className="input" style={{ width: "auto", minHeight: 32, padding: "4px 8px", fontSize: 13 }} aria-label={tt("分队")}
                      value={m.group_no ?? ""} disabled={!!busy}
                      onChange={(e) => act(`${m.id}:group`, () => api(`/api/signups/${m.id}/group`, { body: { group_no: e.target.value ? Number(e.target.value) : null } }))}>
                      <option value="">{tt("未分队")}</option>
                      {Array.from({ length: groups }, (_, i) => <option key={i} value={i + 1}>{tt("第 {0} 队", i + 1)}</option>)}
                    </select>
                    <button className="btn btn-sm btn-ghost" aria-label={tt("上移")} disabled={!!busy} onClick={() => act(`${m.id}:up`, () => api(`/api/signups/${m.id}/move`, { body: { dir: "up" } }))}>{tt("上移")}</button>
                    <button className="btn btn-sm btn-ghost" aria-label={tt("下移")} disabled={!!busy} onClick={() => act(`${m.id}:down`, () => api(`/api/signups/${m.id}/move`, { body: { dir: "down" } }))}>{tt("下移")}</button>
                  </span>
                </div>
              ))}
            </div>
          );
        })}
      </section>
      <section className="panel stack">
        <div className="spread">
          <div className="section-title" style={{ margin: 0 }}>{tt("替补（{0}）", bench.length)}</div>
          <button className="btn btn-sm btn-primary" disabled={!bench.length || !!busy}
            onClick={() => act("promote", () => api(`/api/events/${ev.id}/bench/promote`, { body: {} }), tt("已按顺位补位"))}>{tt("按顺位补位")}</button>
        </div>
        {bench.length === 0 && <p className="small faint">{tt("没有替补。")}</p>}
        {bench.map((b, i) => (
          <div key={b.id} className={`member role-${b.role}`}>
            <span className="r" aria-hidden />
            <span className="num faint">{b.bench_order}</span>
            <span className="name"><CharHover characterId={b.character_id} synced={!!b.bnet_synced_at} verified={!!b.bnet_verified_at}>{b.char_snapshot.name}</CharHover></span>
            <ClassName dict={dict} classId={b.char_snapshot.class_id} specId={b.spec_id} />
            <span className="row" style={{ marginLeft: "auto", gap: 4 }}>
              <button className="btn btn-sm btn-ghost" disabled={i === 0 || !!busy} onClick={() => moveBench(i, -1)}>{tt("上移")}</button>
              <button className="btn btn-sm btn-ghost" disabled={i === bench.length - 1 || !!busy} onClick={() => moveBench(i, 1)}>{tt("下移")}</button>
              <button className="btn btn-sm" disabled={!!busy} onClick={() => act(`${b.id}:accept`, () => api(`/api/signups/${b.id}/review`, { body: { action: "accept" } }), tt("已补位"))}>{tt("补位")}</button>
            </span>
          </div>
        ))}
        <p className="small faint">{tt("编排改动先保存在草稿里，到「发布名单」发布后玩家才能看到。")}</p>
      </section>
    </div>
  );
}

function PublishTab({ ev, draft, published, dict, busy, onPublish }: {
  ev: any; draft: RosterSnapshot; published: { version: number; published_at: string; snapshot: RosterSnapshot } | null; dict: any; busy: string | null; onPublish: () => void;
}) {
  const url = () => `${window.location.origin}/raids/${ev.id}`;
  const gaps = (["tank", "healer", "dps"] as Role[]).map((r) => [r, ev[`quota_${r}`] - draft.members.filter((m) => m.role === r).length] as const).filter(([, n]) => n > 0);
  const sig = (s: RosterSnapshot, dropLeft: boolean) => JSON.stringify([
    s.members.filter((m) => !(dropLeft && m.left)).map((m) => [m.name, m.class_id, m.spec_id, m.role, m.group_no]),
    s.bench.filter((b) => !(dropLeft && b.left)).map((b) => [b.name, b.class_id, b.spec_id, b.role, b.bench_order]),
  ]);
  const same = !!published && !published.snapshot.members.some((m) => m.left) && !published.snapshot.bench.some((b) => b.left) &&
    sig(published.snapshot, false) === sig(draft, false);
  return (
    <div className="two-col">
      <section className="panel stack">
        <div className="spread">
          <div className="section-title" style={{ margin: 0 }}>{tt("预览：将要发布的名单")}</div>
          <span className="tag tag-quiet">{tt("草稿")}</span>
        </div>
        {gaps.length > 0 ? (
          <div className="notice small">{tt("仍有空缺：")}{gaps.map(([r, n]) => `${ROLE_LABEL[r]} ${n}`).join(tt("，"))}{tt("。未满员也可以发布。")}</div>
        ) : <div className="notice ok small">{tt("正式席位已满。")}</div>}
        <RosterView snapshot={draft} dict={dict} />
        <button className="btn btn-primary btn-block" disabled={!!busy || ev.status !== "published" || !!same} onClick={onPublish}>
          {same ? tt("与已发布版本相同") : published ? tt("发布第 {0} 版", published.version + 1) : tt("发布名单")}
        </button>
        {ev.status !== "published" && <p className="small error-text">{tt("只有已发布且未取消的活动可以发布名单。")}</p>}
      </section>
      <section className="panel stack">
        <div className="section-title">{tt("当前公开版本")}</div>
        {published ? (
          <>
            <p className="small muted">{tj("第 {0} 版，发布于 {1}", published.version, <LocalTime value={published.published_at} />)}</p>
            <RosterView snapshot={published.snapshot} dict={dict} />
            <div className="row">
              <button className="btn btn-sm" disabled={!dict} onClick={async () => { await copyText(formatRosterForDiscord(ev, published, dict, url())); toast(tt("名单已复制，可直接粘贴到 Discord")); }}>{tt("复制名单")}</button>
              <button className="btn btn-sm" onClick={async () => { await copyText(url()); toast(tt("活动链接已复制")); }}>{tt("复制活动链接")}</button>
            </div>
          </>
        ) : (
          <>
            <p className="small muted">{tt("还没有发布过名单。可以先分享活动信息招人。")}</p>
            <div className="row">
              <button className="btn btn-sm" disabled={!dict || ev.status === "draft"} onClick={async () => { await copyText(formatEventHeader(ev, dict, url())); toast(tt("活动信息已复制")); }}>{tt("复制活动信息")}</button>
              <button className="btn btn-sm" disabled={ev.status === "draft"} onClick={async () => { await copyText(url()); toast(tt("活动链接已复制")); }}>{tt("复制活动链接")}</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function Settings({ ev, act, reload }: { ev: any; act: ActFn; reload: () => Promise<void> }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const editable = ev.status === "draft" || ev.status === "published";
  return (
    <div className="stack">
      {ev.status === "draft" && (
        <div className="panel spread">
          <span>{tt("草稿还没有公开。确认无误后发布，就会出现在找团列表（或可凭链接访问）。")}</span>
          <div className="row">
            <button className="btn btn-primary" onClick={() => act("publish-ev", () => api(`/api/events/${ev.id}/publish`, { method: "POST" }), tt("活动已发布"))}>{tt("发布活动")}</button>
            <button className="btn btn-danger" onClick={async () => {
              if (!confirm(tt("删除这个草稿？"))) return;
              await api(`/api/events/${ev.id}`, { method: "DELETE" }); toast(tt("草稿已删除")); router.push("/my/events");
            }}>{tt("删除草稿")}</button>
          </div>
        </div>
      )}
      {editable ? (
        <EventForm initial={ev} error={error} actions={[{
          label: tt("保存修改"), primary: true, onClick: async (p) => {
            setError(null);
            try {
              const r = await api(`/api/events/${ev.id}`, { method: "PUT", body: p });
              toast(r.rescheduled && ev.status === "published" ? tt("已保存，已通知报名者时间变更") : tt("已保存"));
              await reload();
            } catch (e) { setError((e as Error).message); }
          },
        }]} />
      ) : <div className="notice">{ev.status === "cancelled" ? tt("活动已取消，不能再编辑。") : tt("活动已结束，不能再编辑。")}</div>}
      {ev.status === "published" && (
        <section className="panel stack">
          <div className="section-title">{tt("取消活动")}</div>
          <p className="small muted">{tt("取消后会通知所有有效报名者，公开链接仍可查看取消原因。")}</p>
          <input className="input" placeholder={tt("取消原因（可选）")} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          <div><button className="btn btn-danger" onClick={() => confirm(tt("确定取消这个活动吗？")) && act("cancel", () => api(`/api/events/${ev.id}/cancel`, { body: { reason } }), tt("活动已取消"))}>{tt("取消活动")}</button></div>
        </section>
      )}
    </div>
  );
}

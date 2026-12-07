"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api, copyText, lookup, toast, useDictionary, useTimeZone } from "@/lib/client";
import { eventPhase, regionLabel, ROLE_LABEL, type RosterSnapshot } from "@/lib/constants";
import { formatEventHeader, formatRosterForDiscord } from "@/lib/discord";
import { formatDate, formatLocal, tzAbbr } from "@/lib/time";
import { AttendanceTag, ClassName, ErrorBox, FactionTag, LocalTime, PhaseTag, StatusTag } from "@/components/ui";
import { SignupSheet } from "@/components/signup-sheet";
import { RosterView } from "@/components/roster-view";
import { useSession } from "@/components/session";
import { RaidChat } from "@/components/raid-chat";
import { PlayerLink, RepLine, useReviewTags } from "@/components/reputation";
import { RaidIcon, Scene } from "@/components/art";
import { Gaps } from "@/components/event-card";

type Data = {
  event: any;
  roster: { version: number; published_at: string; snapshot: RosterSnapshot } | null;
  isLeader: boolean;
  mySignup: any | null;
};

export function EventDetail({ initial }: { initial: Data }) {
  const router = useRouter();
  const search = useSearchParams();
  const session = useSession();
  const dict = useDictionary();
  const tz = useTimeZone();
  const L = lookup(dict);
  const rtags = useReviewTags();
  const [data, setData] = useState(initial);
  const [sheet, setSheet] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator.share === "function"), []);
  const { event: ev, roster, isLeader, mySignup } = data;
  const phase = eventPhase(ev);
  const open = phase === "open";
  const inst = L.inst[ev.instance_id];
  const url = typeof window !== "undefined" ? `${window.location.origin}/raids/${ev.id}` : `/raids/${ev.id}`;

  useEffect(() => setData(initial), [initial]);
  useEffect(() => {
    if (search.get("signup") === "1" && session && open && !mySignup) setSheet(true);
  }, [search, session, open, mySignup]);

  const refresh = async () => {
    setData(await api<Data>(`/api/events/${ev.id}`));
    router.refresh();
  };

  async function withdraw() {
    if (!confirm(mySignup.status === "accepted" ? "撤回后会失去正式席位，确定撤回吗？" : "确定撤回报名吗？")) return;
    try {
      await api(`/api/signups/${mySignup.id}/withdraw`, { method: "POST" });
      toast("已撤回报名");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function report() {
    try {
      await api(`/api/events/${ev.id}/report`, { body: { reason } });
      toast("已提交举报，管理员会处理");
      setReporting(false);
      setReason("");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const realm = L.realm[ev.realm_id];
  const info: [string, string][] = [
    ["大区", realm && L.region[realm.region_id] ? regionLabel(L.region[realm.region_id]) : ""],
    ["区服", realm ? `${realm.name_zh}${L.ruleset[realm.ruleset_id] && realm.name_en !== realm.name_zh ? `（${realm.name_en}）` : ""}` : ""],
    ["团风格", L.style[ev.style_id]?.name_zh ?? ""],
    ["战利品分配", [L.loot[ev.loot_id]?.name_zh, ev.loot_note].filter(Boolean).join("：")],
    ["集合地点", ev.gather_location],
    ["语音要求", ev.voice_requirement],
    ["开门说明", ev.progress_note],
    ["装备与消耗品", ev.gear_requirements],
    ["职业偏好", ev.class_preferences],
    ["最低等级", `${ev.min_level} 级`],
  ].filter(([, v]) => v) as [string, string][];

  const cta = isLeader ? (
    <Link className="btn btn-primary hero-cta" href={`/leader/raids/${ev.id}`}>打开团长工作台</Link>
  ) : !session ? (
    open ? <Link className="btn btn-primary hero-cta" href={`/login?next=${encodeURIComponent(`/raids/${ev.id}?signup=1`)}`}>登录后报名</Link> : null
  ) : mySignup ? (
    <span className="row">我已报名 <StatusTag status={mySignup.status} /></span>
  ) : open ? (
    <button className="btn btn-primary hero-cta" onClick={() => setSheet(true)}>报名</button>
  ) : phase === "closed" ? <span className="tag tag-closed">报名已截止</span> : null;

  return (
    <>
      <header className="hero">
        <Scene instanceId={ev.instance_id} kind="detail" />
        <Link href="/raids" className="btn btn-sm back">← 返回找团</Link>
        <div className="in">
          <RaidIcon instanceId={ev.instance_id} className="big" />
          <div className="ttl">
            {inst?.name_zh ?? ev.instance_id}
            <small>{[inst?.name_en, `${ev.max_size} 人`, ev.title, L.style[ev.style_id]?.name_zh].filter(Boolean).join(" · ")}</small>
          </div>
          <div className="row">
            <PhaseTag ev={ev} />
            {ev.visibility === "unlisted" && <span className="tag tag-quiet">凭链接访问</span>}
            {ev.hidden && <span className="tag tag-cancelled">已被管理员隐藏</span>}
          </div>
          <div className="facts">
            <div><span className="k">开打</span><b className="num big-n">{tz ? `${formatDate(ev.start_at, tz)} ${formatLocal(ev.start_at, tz, { withDate: false })}` : "…"}</b></div>
            <div><span className="k">集合</span><b className="num big-n">{tz ? formatLocal(ev.gather_at, tz, { withDate: false }) : "…"}</b></div>
            <div><span className="k">报名截止</span><b className="num big-n">{tz ? formatLocal(ev.signup_deadline, tz, { withDate: false }) : "…"}</b></div>
            <div><span className="k">服务器与阵营</span><b className="row" style={{ gap: 6 }}>{L.realm[ev.realm_id]?.name_zh}<FactionTag faction={ev.faction} /></b></div>
          </div>
          <div className="row" style={{ gap: 12 }}>
            {cta}
            <span className="small muted">{[L.style[ev.style_id]?.name_zh, L.loot[ev.loot_id]?.name_zh].filter(Boolean).join(" · ")} · 时间按你的时区 {tz ? tzAbbr(new Date(ev.start_at), tz) : ""}</span>
          </div>
          <div className="small orgcmd">
            创建者 <PlayerLink id={ev.leader_id} name={ev.leader_name} />
            <> · 实际指挥 <PlayerLink id={ev.commander_id} name={ev.commander_name} />{ev.commander_character_name ? `（${ev.commander_character_name}）` : ""}</>
            {ev.assistant_id && <> · 副团长 <PlayerLink id={ev.assistant_id} name={ev.assistant_name} /></>}
            <span className={`revb ${ev.review_enabled ? "on" : ""}`}>{ev.review_enabled ? "开启评价" : "不评价"}</span>
          </div>
        </div>
      </header>

      {ev.my_membership && ev.status === "completed" && ev.review_enabled && ev.review_deadline && Date.parse(ev.review_deadline) > Date.now() && !ev.my_membership.no_show && (
        <div className="notice" style={{ marginBottom: 16 }}>
          活动已结束，可以评价本场队友（截止 <LocalTime value={ev.review_deadline} showTz={false} />）。
          <Link className="btn btn-primary btn-sm" style={{ marginLeft: 8 }} href={`/raids/${ev.id}/review`}>去评价</Link>
        </div>
      )}

      {ev.status === "published" && session && (isLeader || session.id === ev.commander_id || session.id === ev.assistant_id || mySignup?.status === "accepted") &&
        (ev.started_at || Date.parse(ev.start_at) - Date.now() <= 2 * 3600_000) && (
        <div className="notice" style={{ marginBottom: 16 }}>
          开打前就绪确认：团长发起后，正式成员在这里选择「已就绪 / 未就绪」。
          <Link className="btn btn-primary btn-sm" style={{ marginLeft: 8 }} href={`/raids/${ev.id}/ready-check`}>就绪确认</Link>
        </div>
      )}

      {phase === "cancelled" && (
        <div className="notice bad" style={{ marginBottom: 16 }}>活动已取消{ev.cancel_reason ? `：${ev.cancel_reason}` : "。"}</div>
      )}
      <ErrorBox error={error} />

      <div className="two-col">
        <div className="stack">
          {mySignup && (
            <section className="panel">
              <div className="section-title">我的报名</div>
              <div className="spread">
                <div className="stack" style={{ gap: 4 }}>
                  <div><b>{mySignup.char_snapshot.name}</b> <ClassName dict={dict} classId={mySignup.char_snapshot.class_id} specId={mySignup.spec_id} /> <span className="muted small">{ROLE_LABEL[mySignup.role as "tank"]}</span></div>
                  <div className="row small"><span className="muted">审核</span><StatusTag status={mySignup.status} /><span className="muted">出勤</span><AttendanceTag value={mySignup.attendance} /></div>
                  {mySignup.status === "bench" && <p className="small muted">替补顺位 #{mySignup.bench_order}</p>}
                  {mySignup.status === "accepted" && mySignup.group_no && <p className="small muted">第 {mySignup.group_no} 队</p>}
                  {mySignup.status === "rejected" && mySignup.reject_reason && <p className="small muted">团长说明：{mySignup.reject_reason}</p>}
                </div>
                <div className="row">
                  {mySignup.status === "pending" && open && <button className="btn btn-sm" onClick={() => setEditing(true)}>修改</button>}
                  {["pending", "accepted", "bench"].includes(mySignup.status) && phase !== "cancelled" && phase !== "completed" && (
                    <button className="btn btn-sm btn-danger" onClick={withdraw}>撤回</button>
                  )}
                </div>
              </div>
              {mySignup.status === "accepted" && open && <p className="small faint" style={{ marginTop: 8 }}>想换角色或职责：截止前撤回后重新报名（会重新进入待审核）。</p>}
            </section>
          )}

          <section className="panel stack">
            <div className="section-title">活动说明</div>
            <dl className="kv">
              {info.map(([k, v]) => (
                <div key={k} style={{ display: "contents" }}>
                  <dt>{k}</dt>
                  <dd className="pre">{v}</dd>
                </div>
              ))}
            </dl>
            {ev.description && <p className="pre">{ev.description}</p>}
            {ev.rules && (<><div className="section-title" style={{ marginTop: 8 }}>团规</div><p className="pre">{ev.rules}</p></>)}
            {ev.discord_invite && (
              <a className="btn btn-sm" href={ev.discord_invite} target="_blank" rel="noopener noreferrer nofollow">加入 Discord 频道</a>
            )}
          </section>
        </div>

        <div className="stack">
          <section className="panel stack" style={{ gap: 10 }}>
            <div className="spread">
              <div className="section-title" style={{ margin: 0 }}>实际指挥 · {ev.commander_name}</div>
              {ev.commander_id && <Link className="btn btn-sm" href={`/players/${ev.commander_id}`}>查看信用主页</Link>}
            </div>
            <RepLine rep={ev.leader_rep} kind="leader" tags={rtags} />
            <p className="small faint">团队创建者和实际指挥的身份始终公开。</p>
          </section>
          <section className="panel">
            <div className="spread" style={{ marginBottom: 10 }}>
              <div className="section-title" style={{ margin: 0 }}>团队配置</div>
              <span className={`tag ${roster ? "tag-open" : "tag-quiet"}`}>{roster ? "名单已出" : "团长挑人中"}</span>
            </div>
            <Gaps ev={ev} head={false} />
            <p className="small muted" style={{ marginTop: 10 }}>所有人都可以报名，团长按这个配置挑人，选完再发布名单。</p>
          </section>
          <section className="panel">
            <div className="spread" style={{ marginBottom: 10 }}>
              <div className="section-title" style={{ margin: 0 }}>名单 {roster && <span className="tag tag-quiet">第 {roster.version} 版</span>}</div>
              {roster && <Link className="small muted" href={`/raids/${ev.id}/roster`}>单独查看</Link>}
            </div>
            {roster ? (
              <>
                <RosterView snapshot={roster.snapshot} dict={dict} />
                <p className="small faint" style={{ marginTop: 10 }}>发布于 <LocalTime value={roster.published_at} /></p>
              </>
            ) : (
              <p className="muted small">团长还没有发布名单。录取结果可以在「我的活动」里查看。</p>
            )}
          </section>
          <section className="panel stack">
            <div className="section-title">分享到 Discord</div>
            <div className="row">
              <button className="btn btn-sm" disabled={!dict} onClick={async () => {
                await copyText(roster ? formatRosterForDiscord(ev, roster, dict!, url) : formatEventHeader(ev, dict!, url));
                toast(roster ? "名单已复制，可直接粘贴到 Discord" : "活动信息已复制");
              }}>{roster ? "复制名单" : "复制活动信息"}</button>
              <button className="btn btn-sm" onClick={async () => { await copyText(url); toast("活动链接已复制"); }}>复制活动链接</button>
              {canShare && (
                <button className="btn btn-sm" onClick={() => navigator.share({ title: ev.title, url }).catch(() => {})}>系统分享</button>
              )}
            </div>
            <p className="small faint">复制的时间使用 Discord 时间戳，每位群成员会看到自己的本地时间。</p>
          </section>
          {session && !isLeader && (
            <div>
              {!reporting ? (
                <button className="btn btn-ghost btn-sm" onClick={() => setReporting(true)}>举报这个活动</button>
              ) : (
                <div className="panel stack">
                  <label className="field"><span>举报原因</span>
                    <textarea className="input" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
                  </label>
                  <div className="row">
                    <button className="btn btn-sm btn-danger" disabled={reason.trim().length < 2} onClick={report}>提交举报</button>
                    <button className="btn btn-sm btn-ghost" onClick={() => setReporting(false)}>取消</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {ev.status !== "draft" && <div style={{ marginTop: 16 }}><RaidChat eventId={ev.id} /></div>}

      {(sheet || editing) && (
        <SignupSheet
          ev={ev}
          existing={editing ? mySignup : null}
          onClose={() => { setSheet(false); setEditing(false); }}
          onDone={async () => { setSheet(false); setEditing(false); await refresh(); }}
        />
      )}
    </>
  );
}

"use client";
import { voiceLabel } from "@/lib/voice";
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
import { VerifiedMark } from "@/components/char-hover";
import { AddToCalendar } from "@/components/calendar";
import { nm, tt } from "@/lib/i18n";
import { alt } from "@/lib/i18n";

type Data = {
  event: any;
  roster: { version: number; published_at: string; snapshot: RosterSnapshot } | null;
  isLeader: boolean;
  mySignup: any | null;
  /** 团员可见的报名表；没开放或你没报名时为 null */
  signupList?: { id: string; name: string; class_id: any; spec_id: string | null; role: string; alt_role: string | null;
    attendance: string; created_at: string; is_leader: boolean; verified: boolean }[] | null;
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
  const { event: ev, roster, isLeader, mySignup, signupList } = data;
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
    if (!confirm(mySignup.status === "accepted" ? tt("撤回后会失去正式席位，确定撤回吗？") : tt("确定撤回报名吗？"))) return;
    try {
      await api(`/api/signups/${mySignup.id}/withdraw`, { method: "POST" });
      toast(tt("已撤回报名"));
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function report() {
    try {
      await api(`/api/events/${ev.id}/report`, { body: { reason } });
      toast(tt("已提交举报，管理员会处理"));
      setReporting(false);
      setReason("");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const realm = L.realm[ev.realm_id];
  const info: [string, string][] = [
    [tt("大区"), realm && L.region[realm.region_id] ? regionLabel(L.region[realm.region_id]) : ""],
    [tt("区服"), realm ? `${nm(realm)}${L.ruleset[realm.ruleset_id] && realm.name_en !== nm(realm) ? tt("（{0}）", realm.name_en) : ""}` : ""],
    [tt("团风格"), nm(L.style[ev.style_id]) ?? ""],
    [tt("战利品分配"), [nm(L.loot[ev.loot_id]), ev.loot_note].filter(Boolean).join(tt("："))],
    [tt("集合地点"), ev.gather_location],
    [tt("语音语言"), voiceLabel(ev.voice_lang)],
    [tt("语音要求"), ev.voice_requirement],
    [tt("开门说明"), ev.progress_note],
    [tt("装备与消耗品"), ev.gear_requirements],
    [tt("职业偏好"), ev.class_preferences],
    [tt("最低等级"), tt("{0} 级", ev.min_level)],
  ].filter(([, v]) => v) as [string, string][];

  const cta = isLeader ? (
    <Link className="btn btn-primary hero-cta" href={`/leader/raids/${ev.id}`}>{tt("打开团长工作台")}</Link>
  ) : !session ? (
    open ? <Link className="btn btn-primary hero-cta" href={`/login?next=${encodeURIComponent(`/raids/${ev.id}?signup=1`)}`}>{tt("登录后报名")}</Link> : null
  ) : mySignup ? (
    <span className="row">{tt("我已报名")}{" "}<StatusTag status={mySignup.status} /></span>
  ) : open ? (
    <button className="btn btn-primary hero-cta" onClick={() => setSheet(true)}>{tt("报名")}</button>
  ) : phase === "closed" ? <span className="tag tag-closed">{tt("报名已截止")}</span> : null;

  return (
    <>
      <header className="hero" data-raid={ev.id}>
        <Scene instanceId={ev.instance_id} kind="detail" />
        <Link href="/raids" className="btn btn-sm back">{tt("← 返回找团")}</Link>
        <div className="in">
          <RaidIcon instanceId={ev.instance_id} className="big" />
          <div className="ttl">
            {nm(inst) ?? ev.instance_id}
            <small>{[alt(inst), tt("{0} 人", ev.max_size), ev.title, nm(L.style[ev.style_id])].filter(Boolean).join(" · ")}</small>
          </div>
          <div className="row">
            <PhaseTag ev={ev} />
            {ev.visibility === "unlisted" && <span className="tag tag-quiet">{tt("凭链接访问")}</span>}
            {ev.hidden && <span className="tag tag-cancelled">{tt("已被管理员隐藏")}</span>}
          </div>
          <div className="facts">
            <div><span className="k">{tt("开打")}</span><b className="num big-n">{tz ? `${formatDate(ev.start_at, tz)} ${formatLocal(ev.start_at, tz, { withDate: false })}` : "…"}</b></div>
            <div><span className="k">{tt("集合")}</span><b className="num big-n">{tz ? formatLocal(ev.gather_at, tz, { withDate: false }) : "…"}</b></div>
            <div><span className="k">{tt("报名截止")}</span><b className="num big-n">{tz ? formatLocal(ev.signup_deadline, tz, { withDate: false }) : "…"}</b></div>
            <div><span className="k">{tt("服务器与阵营")}</span><b className="row" style={{ gap: 6 }}>{nm(L.realm[ev.realm_id])}<FactionTag faction={ev.faction} /></b></div>
          </div>
          <div className="row" style={{ gap: 12 }}>
            {cta}
            <span className="small muted">{[nm(L.style[ev.style_id]), nm(L.loot[ev.loot_id])].filter(Boolean).join(" · ")}{" "}{tt("· 时间按你的时区")}{" "}{tz ? tzAbbr(new Date(ev.start_at), tz) : ""}</span>
          </div>
          <div className="small orgcmd">{tt("创建者")}{" "}<PlayerLink id={ev.leader_id} name={ev.leader_name} />
            <>{" "}{tt("· 实际指挥")}{" "}<PlayerLink id={ev.commander_id} name={ev.commander_name} />{ev.commander_character_name ? tt("（{0}）", ev.commander_character_name) : ""}</>
            {ev.assistant_id && <>{" "}{tt("· 副团长")}{" "}<PlayerLink id={ev.assistant_id} name={ev.assistant_name} /></>}
            <span className={`revb ${ev.review_enabled ? "on" : ""}`}>{ev.review_enabled ? tt("开启评价") : tt("不评价")}</span>
          </div>
        </div>
      </header>

      {ev.my_membership && ev.status === "completed" && ev.review_enabled && ev.review_deadline && Date.parse(ev.review_deadline) > Date.now() && !ev.my_membership.no_show && (
        <div className="notice" style={{ marginBottom: 16 }}>{tt("活动已结束，可以评价本场队友（截止")}{" "}<LocalTime value={ev.review_deadline} showTz={false} />{tt("）。")}<Link className="btn btn-primary btn-sm" style={{ marginLeft: 8 }} href={`/raids/${ev.id}/review`}>{tt("去评价")}</Link>
        </div>
      )}

      {ev.status === "published" && session && (isLeader || session.id === ev.commander_id || session.id === ev.assistant_id || mySignup?.status === "accepted") &&
        (ev.started_at || Date.parse(ev.start_at) - Date.now() <= 2 * 3600_000) && (
        <div className="notice" style={{ marginBottom: 16 }}>{tt("开打前就绪确认：团长发起后，正式成员在这里选择「已就绪 / 未就绪」。")}<Link className="btn btn-primary btn-sm" style={{ marginLeft: 8 }} href={`/raids/${ev.id}/ready-check`}>{tt("就绪确认")}</Link>
        </div>
      )}

      {phase === "cancelled" && (
        <div className="notice bad" style={{ marginBottom: 16 }}>{tt("活动已取消")}{ev.cancel_reason ? tt("：{0}", ev.cancel_reason) : tt("。")}</div>
      )}
      <ErrorBox error={error} />

      <div className="two-col">
        <div className="stack">
          {mySignup && (
            <section className="panel">
              <div className="section-title">{tt("我的报名")}</div>
              <div className="spread">
                <div className="stack" style={{ gap: 4 }}>
                  <div><b>{mySignup.char_snapshot.name}</b> <ClassName dict={dict} classId={mySignup.char_snapshot.class_id} specId={mySignup.spec_id} /> <span className="muted small">{ROLE_LABEL[mySignup.role as "tank"]}</span></div>
                  <div className="row small"><span className="muted">{tt("审核")}</span><StatusTag status={mySignup.status} /><span className="muted">{tt("出勤")}</span><AttendanceTag value={mySignup.attendance} /></div>
                  {mySignup.status === "bench" && <p className="small muted">{tt("替补顺位 #")}{mySignup.bench_order}</p>}
                  {mySignup.status === "accepted" && mySignup.group_no && <p className="small muted">{tt("第 {0} 队", mySignup.group_no)}</p>}
                  {mySignup.status === "rejected" && mySignup.reject_reason && <p className="small muted">{tt("团长说明：")}{mySignup.reject_reason}</p>}
                </div>
                <div className="row">
                  {mySignup.status === "pending" && open && <button className="btn btn-sm" onClick={() => setEditing(true)}>{tt("修改")}</button>}
                  {["pending", "accepted", "bench"].includes(mySignup.status) && phase !== "cancelled" && phase !== "completed" && (
                    <button className="btn btn-sm btn-danger" onClick={withdraw}>{tt("撤回")}</button>
                  )}
                </div>
              </div>
              {mySignup.status === "accepted" && open && <p className="small faint" style={{ marginTop: 8 }}>{tt("想换角色或职责：截止前撤回后重新报名（会重新进入待审核）。")}</p>}
            </section>
          )}

          <section className="panel stack">
            <div className="section-title">{tt("活动说明")}</div>
            <dl className="kv">
              {info.map(([k, v]) => (
                <div key={k} style={{ display: "contents" }}>
                  <dt>{k}</dt>
                  <dd className="pre">{v}</dd>
                </div>
              ))}
            </dl>
            {ev.description && <p className="pre">{ev.description}</p>}
            {ev.rules && (<><div className="section-title" style={{ marginTop: 8 }}>{tt("团规")}</div><p className="pre">{ev.rules}</p></>)}
            {ev.discord_invite && (
              <a className="btn btn-sm" href={ev.discord_invite} target="_blank" rel="noopener noreferrer nofollow">{tt("加入 Discord 频道")}</a>
            )}
          </section>
        </div>

        <div className="stack">
          <section className="panel stack" style={{ gap: 10 }}>
            <div className="spread">
              <div className="section-title" style={{ margin: 0 }}>{tt("实际指挥 ·")}{" "}{ev.commander_name}</div>
              {ev.commander_id && <Link className="btn btn-sm" href={`/players/${ev.commander_id}`}>{tt("查看信用主页")}</Link>}
            </div>
            <RepLine rep={ev.leader_rep} kind="leader" tags={rtags} />
            <p className="small faint">{tt("团队创建者和实际指挥的身份始终公开。")}</p>
          </section>
          <section className="panel">
            <div className="spread" style={{ marginBottom: 10 }}>
              <div className="section-title" style={{ margin: 0 }}>{tt("团队配置")}</div>
              <span className={`tag ${roster ? "tag-open" : "tag-quiet"}`}>{roster ? tt("名单已出") : tt("团长挑人中")}</span>
            </div>
            <Gaps ev={ev} head={false} />
            <p className="small muted" style={{ marginTop: 10 }}>{tt("所有人都可以报名，团长按这个配置挑人，选完再发布名单。")}</p>
          </section>
          <section className="panel">
            <div className="spread" style={{ marginBottom: 10 }}>
              <div className="section-title" style={{ margin: 0 }}>{tt("名单")}{" "}{roster && <span className="tag tag-quiet">{tt("第 {0} 版", roster.version)}</span>}</div>
              {roster && <Link className="small muted" href={`/raids/${ev.id}/roster`}>{tt("单独查看")}</Link>}
            </div>
            {roster ? (
              <>
                <RosterView snapshot={roster.snapshot} dict={dict} />
                <p className="small faint" style={{ marginTop: 10 }}>{tt("发布于")}{" "}<LocalTime value={roster.published_at} /></p>
              </>
            ) : (
              <p className="muted small">{tt("团长还没有发布名单。录取结果可以在「我的活动」里查看。")}</p>
            )}
          </section>
          {signupList && (
            <section className="panel">
              <div className="spread" style={{ marginBottom: 10 }}>
                <div className="section-title" style={{ margin: 0 }}>{tt("报名表")} <span className="faint">({signupList.length})</span></div>
                <span className="tag tag-quiet">{ev.signups_visible ? tt("已报名的玩家可见") : tt("仅团长可见")}</span>
              </div>
              {signupList.length ? (
                <div className="signup-list">
                  {(["tank", "healer", "dps"] as const).map((r) => {
                    const list = signupList.filter((x) => x.role === r);
                    if (!list.length) return null;
                    return (
                      <div key={r} className={`sl-col r-${r}`}>
                        <h4><i className="pip" />{ROLE_LABEL[r]} <span className="faint">{list.length}</span></h4>
                        {list.map((x) => (
                          <div key={x.id} className={`sl-row ${mySignup?.id === x.id ? "me" : ""}`}>
                            <b style={{ color: L.cls[x.class_id]?.color }}>{x.name}</b>
                            {x.verified && <VerifiedMark />}
                            <ClassName dict={dict} classId={x.class_id} specId={x.spec_id ?? undefined} />
                            {x.is_leader && <span className="tag tag-quiet">{tt("团长")}</span>}
                            {x.attendance !== "confirmed" && <AttendanceTag value={x.attendance as "late"} />}
                            {x.alt_role && <span className="small faint">{tt("可转 {0}", ROLE_LABEL[x.alt_role as "tank"])}</span>}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              ) : <p className="muted small">{tt("还没有人报名。")}</p>}
              <p className="small faint" style={{ marginTop: 10 }}>
                {tt("报名表只列出谁报了名，不代表录取。最终名单以团长发布的为准。")}
              </p>
            </section>
          )}
          {phase !== "cancelled" && phase !== "completed" && (isLeader || (roster && (mySignup?.status === "accepted" || mySignup?.status === "bench"))) && (
            <AddToCalendar ev={ev} instance={nm(inst) ?? ev.instance_id} />
          )}
          <section className="panel stack">
            <div className="section-title">{tt("分享到 Discord")}</div>
            <div className="row">
              <button className="btn btn-sm" disabled={!dict} onClick={async () => {
                await copyText(roster ? formatRosterForDiscord(ev, roster, dict!, url) : formatEventHeader(ev, dict!, url));
                toast(roster ? tt("名单已复制，可直接粘贴到 Discord") : tt("活动信息已复制"));
              }}>{roster ? tt("复制名单") : tt("复制活动信息")}</button>
              <button className="btn btn-sm" onClick={async () => { await copyText(url); toast(tt("活动链接已复制")); }}>{tt("复制活动链接")}</button>
              {canShare && (
                <button className="btn btn-sm" onClick={() => navigator.share({ title: ev.title, url }).catch(() => {})}>{tt("系统分享")}</button>
              )}
            </div>
            <p className="small faint">{tt("复制的时间使用 Discord 时间戳，每位群成员会看到自己的本地时间。")}</p>
          </section>
          {session && !isLeader && (
            <div>
              {!reporting ? (
                <button className="btn btn-ghost btn-sm" onClick={() => setReporting(true)}>{tt("举报这个活动")}</button>
              ) : (
                <div className="panel stack">
                  <label className="field"><span>{tt("举报原因")}</span>
                    <textarea className="input" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
                  </label>
                  <div className="row">
                    <button className="btn btn-sm btn-danger" disabled={reason.trim().length < 2} onClick={report}>{tt("提交举报")}</button>
                    <button className="btn btn-sm btn-ghost" onClick={() => setReporting(false)}>{tt("取消")}</button>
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

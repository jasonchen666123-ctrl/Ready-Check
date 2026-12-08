"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, lookup, useDictionary } from "@/lib/client";
import { ROLE_LABEL, eventPhase } from "@/lib/constants";
import { AttendanceTag, ClassName, Empty, ErrorBox, LocalTime, PhaseTag, StatusTag } from "@/components/ui";
import { useSession } from "@/components/session";
import { RaidIcon } from "@/components/art";
import { nm, tt } from "@/lib/i18n";
import { CharHover } from "@/components/char-hover";

export default function MyEventsPage() {
  const session = useSession();
  const dict = useDictionary();
  const L = lookup(dict);
  const params = useSearchParams();
  const [tab, setTab] = useState<"joined" | "led">(params?.get("tab") === "led" ? "led" : "joined");
  const [signups, setSignups] = useState<any[] | null>(null);
  const [led, setLed] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api("/api/me/signups").then(setSignups).catch((e) => setError(e.message));
    api("/api/me/events").then(setLed).catch((e) => setError(e.message));
  }, [session]);

  if (!session) return <Empty action={<Link className="btn btn-primary" href="/login?next=/my/events">{tt("登录")}</Link>}>{tt("登录后查看你报名和组织的活动。")}</Empty>;

  return (
    <>
      <header className="page-head">
        <div><h1>{tt("我的活动")}</h1><p className="sub">{tt("报名进度。出勤意向由你填写，审核结果由团长决定；你组织的团也在这里。")}</p></div>
        <Link className="btn btn-primary" href="/leader/raids/new">{tt("建团")}</Link>
      </header>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "joined"} onClick={() => setTab("joined")}>{tt("已报名")}{" "}{signups ? `(${signups.length})` : ""}</button>
        <button role="tab" aria-selected={tab === "led"} onClick={() => setTab("led")}>{tt("我组织的")}{" "}{led ? `(${led.length})` : ""}</button>
      </div>
      <ErrorBox error={error} />
      {tab === "joined" && (
        signups?.length === 0 ? <Empty action={<Link className="btn" href="/raids">{tt("去找团")}</Link>}>{tt("还没有报名任何活动。")}</Empty> : (
          <div className="panel list">
            {signups?.map((s) => (
              <Link key={s.id} href={`/raids/${s.event_id}`} className="evrow">
                <RaidIcon instanceId={s.instance_id} />
                <div className="stack" style={{ gap: 6 }}>
                <div className="spread">
                  <b>{s.title}</b>
                  <PhaseTag ev={{ status: s.event_status, signup_deadline: s.signup_deadline, start_at: s.start_at }} />
                </div>
                <div className="row small muted">
                  <LocalTime value={s.start_at} /> <span>{nm(L.inst[s.instance_id])}</span>
                </div>
                <div className="row small">
                  <span><CharHover characterId={s.character_id}>{s.char_snapshot.name}</CharHover></span>
                  <ClassName dict={dict} classId={s.char_snapshot.class_id} specId={s.spec_id} />
                  <span className="muted">{ROLE_LABEL[s.role as "dps"]}</span>
                  <span className="muted">{tt("审核")}</span><StatusTag status={s.status} />
                  <span className="muted">{tt("出勤")}</span><AttendanceTag value={s.attendance} />
                  {s.status === "bench" && <span className="muted">{tt("替补 #")}{s.bench_order}</span>}
                  {s.status === "accepted" && s.group_no && <span className="muted">{tt("第 {0} 队", s.group_no)}</span>}
                </div>
                </div>
              </Link>
            ))}
          </div>
        )
      )}
      {tab === "led" && (
        led?.length === 0 ? <Empty action={<Link className="btn btn-primary" href="/leader/raids/new">{tt("建团")}</Link>}>{tt("你还没有组织过活动。")}</Empty> : (
          <div className="panel list">
            {led?.map((e) => {
              const pending = e.candidate_count;
              return (
                <Link key={e.id} href={`/leader/raids/${e.id}`} className="evrow">
                  <RaidIcon instanceId={e.instance_id} />
                  <div className="stack" style={{ gap: 6 }}>
                  <div className="spread"><b>{e.title}</b><PhaseTag ev={e} /></div>
                  <div className="row small muted">
                    <LocalTime value={e.start_at} />
                    <span>{tt("正式")}{" "}<span className="num">{e.accepted_tank + e.accepted_healer + e.accepted_dps}/{e.max_size}</span></span>
                    <span>{tt("候选")}{" "}<span className="num">{pending}</span></span>
                    <span>{e.roster_version ? tt("名单第 {0} 版", e.roster_version) : tt("名单未发布")}</span>
                    {eventPhase(e) === "draft" && <span>{tt("草稿，仅你可见")}</span>}
                  </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )
      )}
    </>
  );
}

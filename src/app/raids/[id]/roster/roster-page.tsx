"use client";
import Link from "next/link";
import { copyText, toast, useDictionary } from "@/lib/client";
import { formatRosterForDiscord } from "@/lib/discord";
import type { RosterSnapshot } from "@/lib/constants";
import { LocalTime, PhaseTag } from "@/components/ui";
import { RosterView } from "@/components/roster-view";

export function RosterPage({ event: ev, roster }: { event: any; roster: { version: number; published_at: string; snapshot: RosterSnapshot } | null }) {
  const dict = useDictionary();
  const url = () => `${window.location.origin}/raids/${ev.id}`;
  return (
    <>
      <header className="page-head">
        <div className="stack" style={{ gap: 6 }}>
          <div className="row"><PhaseTag ev={ev} />{roster && <span className="tag tag-quiet">第 {roster.version} 版</span>}</div>
          <h1>{ev.title}</h1>
          <p>开打 <LocalTime value={ev.start_at} /></p>
        </div>
        <Link className="btn" href={`/raids/${ev.id}`}>活动详情</Link>
      </header>
      {roster ? (
        <div className="two-col">
          <section className="panel"><RosterView snapshot={roster.snapshot} dict={dict} /></section>
          <section className="panel stack">
            <div className="row">
              <button className="btn btn-primary btn-sm" disabled={!dict} onClick={async () => {
                await copyText(formatRosterForDiscord(ev, roster, dict!, url()));
                toast("名单已复制，可直接粘贴到 Discord");
              }}>复制名单</button>
              <button className="btn btn-sm" onClick={async () => { await copyText(url()); toast("活动链接已复制"); }}>复制活动链接</button>
            </div>
            <p className="small faint">发布于 <LocalTime value={roster.published_at} />。公开名单只显示角色名、职业、专精、职责和分队。</p>
          </section>
        </div>
      ) : (
        <div className="empty"><p>团长还没有发布名单。</p></div>
      )}
    </>
  );
}

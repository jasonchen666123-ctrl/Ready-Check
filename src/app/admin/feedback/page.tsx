"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, toast } from "@/lib/client";
import { Empty, ErrorBox, LocalTime } from "@/components/ui";
import { useSession } from "@/components/session";
import { tr, tt } from "@/lib/i18n";

type F = { id: string; category: string; body: string; page: string; user_agent: string; app_version: string; status: string; admin_note: string; created_at: string; user_id: string | null; display_name: string | null };
const CAT: Record<string, string> = tr({ bug: "问题", suggestion: "建议", other: "其他" });

export default function FeedbackAdmin() {
  const session = useSession();
  const [status, setStatus] = useState("open");
  const [d, setD] = useState<{ items: F[]; counts: Record<string, number> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api(`/api/admin/feedback?status=${status}`).then(setD).catch((e) => setError(e.message)), [status]);
  useEffect(() => { if (session?.isAdmin) load(); }, [session, load]);
  if (!session?.isAdmin) return <Empty>{tt("需要管理员权限。")}</Empty>;
  const mark = (f: F, st: string) => api(`/api/admin/feedback/${f.id}`, { method: "PATCH", body: { status: st, admin_note: f.admin_note } }).then(() => { toast(st === "done" ? tt("已标为处理完") : tt("已重新打开")); load(); }).catch((e) => toast(e.message, true));
  return (
    <>
      <header className="page-head"><div><h1>{tt("测试反馈")}</h1><p>{tt("玩家在任何页面点「反馈」提交的问题和建议。")}</p></div><Link className="btn btn-sm" href="/admin">{tt("举报与评价审核")}</Link></header>
      <ErrorBox error={error} />
      <div className="row" style={{ marginBottom: 12 }}>
        {[["open", tt("待处理")], ["done", tt("已处理")], ["all", tt("全部")]].map(([k, l]) => (
          <button key={k} className="chip" aria-pressed={status === k} onClick={() => setStatus(k)}>{l}{k !== "all" && d?.counts[k] ? ` ${d.counts[k]}` : ""}</button>
        ))}
      </div>
      {d?.items.length === 0 && <Empty>{tt("这里没有反馈。")}</Empty>}
      <div className="stack">
        {d?.items.map((f) => (
          <article key={f.id} className="panel stack" style={{ gap: 6 }}>
            <div className="spread">
              <span className="row"><span className={`tag ${f.category === "bug" ? "tag-closed" : "tag-open"}`}>{CAT[f.category]}</span>
                {f.user_id ? <Link className="player-link" href={`/players/${f.user_id}`}>{f.display_name}</Link> : <span className="faint">{tt("已注销用户")}</span>}</span>
              <span className="small faint"><LocalTime value={f.created_at} /></span>
            </div>
            <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{f.body}</p>
            <p className="small faint" style={{ margin: 0 }}>{tt("页面")}{" "}{f.page ? <Link href={f.page}>{f.page}</Link> : "—"}{" "}{tt("· 版本")}{" "}{f.app_version || "—"} · {f.user_agent.slice(0, 120)}</p>
            <div className="row">{f.status === "open" ? <button className="btn btn-sm btn-primary" onClick={() => mark(f, "done")}>{tt("标为处理完")}</button> : <button className="btn btn-sm" onClick={() => mark(f, "open")}>{tt("重新打开")}</button>}</div>
          </article>
        ))}
      </div>
    </>
  );
}

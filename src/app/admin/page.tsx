"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, toast } from "@/lib/client";
import { Empty, ErrorBox, LocalTime } from "@/components/ui";
import { useSession } from "@/components/session";
import { ReputationSettingsAdmin, ReviewModeration, TagAdmin } from "@/components/admin-reputation";
import { tt } from "@/lib/i18n";

export default function AdminPage() {
  const session = useSession();
  const [list, setList] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api("/api/admin/reports").then(setList).catch((e) => setError(e.message));
  useEffect(() => { if (session?.isAdmin) load(); }, [session]);
  if (!session?.isAdmin) return <Empty>{tt("需要管理员权限。")}</Empty>;
  async function act(id: string, action: string) {
    try {
      await api(`/api/admin/reports/${id}`, { body: { action } });
      toast(action === "hide" ? tt("活动已隐藏") : action === "unhide" ? tt("活动已恢复") : tt("举报已驳回"));
      load();
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <>
      <header className="page-head"><div><h1>{tt("举报与评价审核")}</h1><p>{tt("隐藏的活动不会出现在列表和公开链接中，团长仍可看到。")}</p></div><div className="row"><Link className="btn btn-sm btn-primary" href="/admin/monitor">{tt("运行数据")}</Link><Link className="btn btn-sm" href="/admin/feedback">{tt("测试反馈")}</Link></div></header>
      <ErrorBox error={error} />
      <div className="section-title">{tt("活动举报")}</div>
      {list?.length === 0 && <p className="small muted">{tt("没有活动举报。")}</p>}
      <div className="panel list" hidden={!list?.length}>
        {list?.map((r) => (
          <div key={r.id} className="stack" style={{ gap: 6 }}>
            <div className="spread">
              <Link href={`/raids/${r.event_id}`}><b>{r.title}</b></Link>
              <span className={`tag ${r.status === "open" ? "tag-pending" : "tag-quiet"}`}>{r.status === "open" ? tt("待处理") : r.status === "resolved" ? tt("已处理") : tt("已驳回")}</span>
            </div>
            <p className="small">{r.reason}</p>
            <p className="small faint">{r.reporter}{tt("，")}<LocalTime value={r.created_at} /></p>
            <div className="row">
              {!r.hidden_at && <button className="btn btn-sm btn-danger" onClick={() => act(r.id, "hide")}>{tt("隐藏活动")}</button>}
              {r.hidden_at && <button className="btn btn-sm" onClick={() => act(r.id, "unhide")}>{tt("恢复活动")}</button>}
              {r.status === "open" && <button className="btn btn-sm btn-ghost" onClick={() => act(r.id, "dismiss")}>{tt("驳回")}</button>}
            </div>
          </div>
        ))}
      </div>
      <div className="stack" style={{ marginTop: 16 }}>
        <ReviewModeration />
        <TagAdmin />
        <ReputationSettingsAdmin />
      </div>
    </>
  );
}

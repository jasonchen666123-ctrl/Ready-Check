"use client";
import Link from "next/link";
import { MessageButton } from "@/components/dm";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, lookup, toast, useDictionary } from "@/lib/client";
import { ROLE_LABEL, type Role } from "@/lib/constants";
import { ClassName, Empty, LocalTime } from "@/components/ui";
import { Avatar, Distribution, Stars, TagChip, useReviewTags, type ReviewTag } from "@/components/reputation";
import { useSession } from "@/components/session";
import { nm, tr, tt } from "@/lib/i18n";

type Review = {
  id: string; rating: number; comment: string | null; reviewee_member_role: string; reviewee_combat_role: Role | null;
  published_at: string; event_id: string; event_title: string; instance_id: string; start_at: string; tag_ids: string[];
};
type Section =
  | { visibility: "hidden" }
  | { visibility: "all" | "no_text" | "hidden"; self_view_of_hidden?: boolean; avg: number | null; count: number; weighted: number;
      dist: number[]; tags: { id: string; n: number }[]; raids: number; role_scores?: Record<string, { count: number; avg: number }>;
      recent: Review[]; next_cursor: string | null };
type Data = {
  player: { id: string; display_name: string; created_at: string; characters: { id: string; name: string; class_id: string; realm_id: string }[] };
  leader: Section; member: Section;
  organized: { id: string; title: string; instance_id: string; start_at: string; status: string; organizer: boolean; commander: boolean }[];
};
const VIS = tr({ all: "公开全部", no_text: "仅公开星级和标签", hidden: "未公开" });

export default function PlayerPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dict = useDictionary();
  const L = lookup(dict);
  const tags = useReviewTags();
  const session = useSession();
  useEffect(() => { api<Data>(`/api/players/${id}`).then(setData).catch((e) => setError(e.message)); }, [id]);
  if (error) return <Empty>{error}</Empty>;
  if (!data) return <p className="muted">{tt("加载中…")}</p>;
  const p = data.player;
  const self = session?.id === p.id;
  return (
    <>
      <header className="page-head">
        <div className="row" style={{ gap: 12 }}>
          <Avatar name={p.display_name} color={dict?.classes.find((c) => c.id === p.characters[0]?.class_id)?.color} />
          <div className="stack" style={{ gap: 2 }}>
            <h1 style={{ margin: 0 }}>{p.display_name}</h1>
            <p className="small muted" style={{ margin: 0 }}>
              {p.characters.map((c, i) => <span key={c.id}>{i ? tt("、") : ""}{c.name} <ClassName dict={dict} classId={c.class_id} /> {nm(L.realm[c.realm_id])}</span>)}
            </p>
          </div>
        </div>
        {self ? <Link className="btn" href="/me#reputation">{tt("评分隐私设置")}</Link> : <MessageButton userId={p.id} />}
      </header>
      <div className="rep-grid">
        <RepSection title={tt("团长信用")} kind="leader" s={data.leader} tags={tags} playerId={p.id} self={self} dict={dict} />
        <RepSection title={tt("团员信用")} kind="member" s={data.member} tags={tags} playerId={p.id} self={self} dict={dict} />
      </div>
      <section className="panel" style={{ marginTop: 14 }}>
        <div className="section-title">{tt("组织与指挥过的团")}</div>
        <p className="small faint">{tt("团队创建者和实际指挥的身份始终公开，不受评分隐私设置影响。")}</p>
        {data.organized.length === 0 ? <p className="muted small">{tt("还没有。")}</p> : data.organized.map((e) => (
          <div key={e.id} className="spread small" style={{ borderTop: "1px solid var(--line)", padding: "8px 0" }}>
            <span><Link href={`/raids/${e.id}`}>{e.title}</Link> <span className="muted">{nm(L.inst[e.instance_id])}</span></span>
            <span className="muted">{[e.organizer && tt("创建者"), e.commander && tt("指挥")].filter(Boolean).join(" · ")} · <LocalTime value={e.start_at} showTz={false} /></span>
          </div>
        ))}
      </section>
    </>
  );
}

function RepSection({ title, kind, s, tags, playerId, self, dict }: {
  title: string; kind: "leader" | "member"; s: Section; tags: Record<string, ReviewTag>; playerId: string; self: boolean; dict: any;
}) {
  const [items, setItems] = useState<Review[]>("recent" in s ? s.recent : []);
  const [cursor, setCursor] = useState<string | null>("next_cursor" in s ? s.next_cursor : null);
  const more = useCallback(async () => {
    const r = await api<{ items: Review[]; next_cursor: string | null }>(`/api/players/${playerId}/reviews?kind=${kind}&cursor=${encodeURIComponent(cursor ?? "")}`);
    setItems((x) => [...x, ...r.items]);
    setCursor(r.next_cursor);
  }, [cursor, kind, playerId]);

  if (!("count" in s)) {
    return <section className="panel"><div className="section-title">{title}</div><p className="muted">{tt("评分未公开")}</p></section>;
  }
  return (
    <section className="panel stack">
      <div className="spread">
        <div className="section-title" style={{ margin: 0 }}>{title}</div>
        {self && <span className="small muted">{tt("对外：")}{VIS[s.visibility]}</span>}
      </div>
      {s.self_view_of_hidden && <p className="small faint">{tt("你已隐藏这部分评分，别人看到的是「评分未公开」。")}</p>}
      {s.avg == null ? (
        <p className="muted">{kind === "leader" ? tt("暂无团长评价") : tt("新玩家 · 暂无评价")}<span className="small faint">{tt("（")}{kind === "leader" ? tt("带团") : tt("参团")} {s.raids}{" "}{tt("次）")}</span></p>
      ) : (
        <>
          <div className="rep-score">
            <span className="big num">{s.avg.toFixed(1)}</span><span className="muted">/ 5</span>
            <Stars value={s.avg} size={18} />
            <span className="small muted">{s.count}{" "}{tt("条有效评价 ·")}{" "}{kind === "leader" ? tt("带团") : tt("参团")} {s.raids}{" "}{tt("次")}</span>
          </div>
          <Distribution dist={s.dist} />
          {s.role_scores && Object.keys(s.role_scores).length > 0 && (
            <div className="row small">
              {(["tank", "healer", "dps"] as Role[]).filter((r) => s.role_scores![r]).map((r) => (
                <span key={r} className="tag">{ROLE_LABEL[r]} <b className="num">{s.role_scores![r].avg.toFixed(1)}</b> <span className="muted">({s.role_scores![r].count})</span></span>
              ))}
            </div>
          )}
          <div className="chips">
            {s.tags.slice(0, 6).map((t) => <TagChip key={t.id} id={t.id} tag={tags[t.id]} n={t.n} />)}
          </div>
        </>
      )}
      {items.length > 0 && <div className="small muted">{tt("最近评价")}</div>}
      <div>
        {items.map((r) => <ReviewRow key={r.id} r={r} tags={tags} self={self} dict={dict} />)}
      </div>
      {cursor && <button className="btn btn-sm" onClick={more}>{tt("查看更多评价")}</button>}
    </section>
  );
}

function ReviewRow({ r, tags, self, dict }: { r: Review; tags: Record<string, ReviewTag>; self: boolean; dict: any }) {
  const L = lookup(dict);
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  async function send() {
    try {
      await api(`/api/reviews/${r.id}/report`, { body: { kind: self ? "appeal" : "report", reason } });
      toast(self ? tt("申诉已提交，管理员会审核") : tt("举报已提交，管理员会审核"));
      setOpen(false);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }
  return (
    <div className="review-item">
      <div className="spread small">
        <span><Stars value={r.rating} /> <span className="muted">{r.event_title} · {nm(L.inst[r.instance_id])}{r.reviewee_combat_role ? ` · ${ROLE_LABEL[r.reviewee_combat_role]}` : ""}</span></span>
        <span className="faint">{tt("活动")}{" "}<LocalTime value={r.start_at} showTz={false} /></span>
      </div>
      {r.tag_ids.length > 0 && <div className="chips">{r.tag_ids.map((t) => <TagChip key={t} id={t} tag={tags[t]} />)}</div>}
      {r.comment && <p className="small" style={{ margin: 0 }}>{r.comment}</p>}
      {session && (open ? (
        <div className="row">
          <input className="input" style={{ flex: 1 }} maxLength={500} placeholder={self ? tt("申诉理由") : tt("举报理由")} value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="btn btn-sm" disabled={reason.trim().length < 2} onClick={send}>{tt("提交")}</button>
          <button className="btn btn-sm btn-ghost" onClick={() => setOpen(false)}>{tt("取消")}</button>
        </div>
      ) : (
        <button className="btn btn-sm btn-ghost" style={{ justifySelf: "start" }} onClick={() => setOpen(true)}>{self ? tt("申诉") : tt("举报")}</button>
      ))}
    </div>
  );
}

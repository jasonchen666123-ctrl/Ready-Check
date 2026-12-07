"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, toast } from "@/lib/client";
import { useSession } from "./session";

type Msg = {
  id: string; user_id: string; author_name: string; author_class: string | null; author_role: string; kind: "message" | "announcement";
  body: string; deleted: boolean; pinned: boolean; created_at: string; mine: boolean; can_delete: boolean;
};
type Data = {
  policy: string; me: { can_post: boolean; reason: string | null; is_manager: boolean; name: string };
  pinned: Msg[]; messages: Msg[]; older_cursor: string | null; muted_user_ids: string[];
};

const POLICY: Record<string, string> = {
  everyone: "所有玩家都能发言", signed_up: "报名的人能发言", roster: "只有正式名单能发言", leaders: "只有团长能发言", off: "关闭聊天",
};
const REASON: Record<string, string> = {
  login: "登录后才能发言。", signed_up: "报名后就能在这里聊天。", roster: "团长设置了只有正式名单成员能发言。",
  leaders: "团长设置了只有团长能发言。", off: "团长已关闭聊天，历史消息仍可查看。", muted: "你已被团长禁言。",
  region: "只能在自己大区的团里发言。", cancelled: "活动已取消。",
};
const ROLE: Record<string, string> = { leader: "团长", commander: "指挥", assistant: "副团长" };

function time(iso: string) {
  const d = new Date(iso), today = new Date().toDateString() === d.toDateString();
  return new Intl.DateTimeFormat("zh-CN", today ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}

export function RaidChat({ eventId }: { eventId: string }) {
  const session = useSession();
  const [d, setD] = useState<Data | null>(null);
  const [text, setText] = useState("");
  const [announce, setAnnounce] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  const load = useCallback(() => api<Data>(`/api/events/${eventId}/chat`).then(setD).catch(() => {}), [eventId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const es = new EventSource(`/api/events/${eventId}/chat/stream`);
    es.addEventListener("message", (e) => {
      const m: Msg = JSON.parse((e as MessageEvent).data);
      setD((x) => x && (x.messages.some((y) => y.id === m.id) ? x : { ...x, messages: [...x.messages, m], pinned: m.pinned ? [m] : x.pinned }));
    });
    es.addEventListener("update", (e) => {
      const m: Msg = JSON.parse((e as MessageEvent).data);
      setD((x) => x && { ...x, messages: x.messages.map((y) => (y.id === m.id ? m : y)), pinned: m.pinned ? [m] : x.pinned.filter((y) => y.id !== m.id) });
    });
    es.addEventListener("policy", () => load());
    return () => es.close();
  }, [eventId, load]);
  useEffect(() => { const el = box.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [d?.messages.length]);

  if (!d) return null;
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const m = await api<Msg>(`/api/events/${eventId}/chat`, { body: { body: text, announce } });
      stick.current = true;
      setD((x) => x && (x.messages.some((y) => y.id === m.id) ? x : { ...x, messages: [...x.messages, m], pinned: m.pinned ? [m] : x.pinned }));
      setText(""); setAnnounce(false);
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const older = async () => {
    if (!d.older_cursor) return;
    const r = await api<Data>(`/api/events/${eventId}/chat?before=${encodeURIComponent(d.older_cursor)}`);
    stick.current = false;
    setD((x) => x && { ...x, messages: [...r.messages, ...x.messages], older_cursor: r.older_cursor });
  };
  const run = (p: Promise<unknown>, ok?: string) => p.then(() => { if (ok) toast(ok); load(); }).catch((e) => toast(e.message, true));
  const muted = new Set(d.muted_user_ids);

  return (
    <section id="chat" className="panel stack chat" aria-labelledby="chat-h">
      <div className="spread">
        <h2 id="chat-h">团聊天</h2>
        {d.me.is_manager ? (
          <label className="row small muted">发言权限
            <select className="input" style={{ width: "auto", minHeight: 36, padding: "4px 8px" }} value={d.policy}
              onChange={(e) => run(api(`/api/events/${eventId}/chat/policy`, { method: "PUT", body: { policy: e.target.value } }), "已更新发言权限")}>
              {Object.entries(POLICY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        ) : <span className="small faint">{POLICY[d.policy]}</span>}
      </div>

      {d.pinned[0] && (
        <div className="chat-pin" role="note">
          <span className="small" style={{ color: "var(--gold)" }}>置顶公告 · {d.pinned[0].author_name} · {time(d.pinned[0].created_at)}</span>
          <p>{d.pinned[0].body}</p>
          {d.me.is_manager && <button className="btn btn-ghost btn-sm" onClick={() => run(api(`/api/chat-messages/${d.pinned[0].id}/pin`, { body: { pinned: false } }))}>取消置顶</button>}
        </div>
      )}

      <div className="chat-list" ref={box} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }} aria-live="polite">
        {d.older_cursor && <button className="btn btn-ghost btn-sm" onClick={older}>加载更早的消息</button>}
        {d.messages.length === 0 && <p className="small muted" style={{ textAlign: "center", padding: 20 }}>还没有人说话。</p>}
        {d.messages.map((m) => (
          <div key={m.id} className={`chat-msg ${m.kind} ${m.mine ? "mine" : ""}`}>
            <div className="chat-head">
              <Link className="player-link" href={`/players/${m.user_id}`}>{m.author_name}</Link>
              {ROLE[m.author_role] && <span className="role-badge lead">{ROLE[m.author_role]}</span>}
              {m.kind === "announcement" && <span className="tag tag-closed">公告</span>}
              {muted.has(m.user_id) && <span className="tag tag-quiet">已禁言</span>}
              <time className="faint" dateTime={m.created_at}>{time(m.created_at)}</time>
            </div>
            {m.deleted ? <p className="faint small">消息已删除</p> : <p className="chat-body">{m.body}</p>}
            {!m.deleted && (m.can_delete || d.me.is_manager) && (
              <div className="chat-acts">
                {d.me.is_manager && !m.pinned && <button onClick={() => run(api(`/api/chat-messages/${m.id}/pin`, { body: { pinned: true } }), "已置顶")}>置顶</button>}
                {d.me.is_manager && !m.mine && !ROLE[m.author_role] && (
                  <button onClick={() => run(api(`/api/events/${eventId}/chat/mutes`, { body: { user_id: m.user_id, muted: !muted.has(m.user_id) } }), muted.has(m.user_id) ? "已解除禁言" : "已禁言")}>
                    {muted.has(m.user_id) ? "解除禁言" : "禁言"}
                  </button>
                )}
                {m.can_delete && <button onClick={() => confirm("删除这条消息？") && run(api(`/api/chat-messages/${m.id}`, { method: "DELETE" }))}>删除</button>}
              </div>
            )}
          </div>
        ))}
      </div>

      {d.me.can_post ? (
        <div className="chat-compose">
          <textarea className="input" rows={2} maxLength={500} value={text} placeholder={announce ? "公告内容：集合时间、地点、注意事项……" : `以 ${d.me.name} 的身份发言`}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
          <div className="spread">
            {d.me.is_manager ? (
              <label className="row small muted" style={{ gap: 6 }}><input type="checkbox" checked={announce} onChange={(e) => setAnnounce(e.target.checked)} />作为公告发布（置顶，并通知报名的人）</label>
            ) : <span className="small faint">{text.length}/500</span>}
            <button className="btn btn-primary btn-sm" disabled={busy || !text.trim()} onClick={send}>{announce ? "发布公告" : "发送"}</button>
          </div>
        </div>
      ) : (
        <p className="small muted">{REASON[d.me.reason ?? ""] ?? "当前不能发言。"}{!session && <> <Link className="player-link" href={`/login?next=/raids/${eventId}`}>登录</Link></>}</p>
      )}
    </section>
  );
}

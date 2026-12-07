"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, toast } from "@/lib/client";
import { useSession } from "./session";
import { useNotify } from "./notifications";

type Conv = {
  id: string; kind: "direct" | "group"; title: string; other_user_id: string | null; member_count: number; unread: number;
  last: { body: string; kind: string; user_id: string | null; created_at: string; author: string | null } | null; last_message_at: string;
};
type Msg = { id: string; user_id: string | null; kind: "text" | "system"; body: string; deleted: boolean; created_at: string; author: string | null; mine: boolean };
type Member = { id: string; display_name: string; role: "owner" | "admin" | "member"; main_character: string | null; class_id: string | null };
type Detail = { id: string; kind: "direct" | "group"; title: string; my_role: string; members: Member[]; can_send: boolean; i_blocked: boolean };
type Person = { id: string; display_name: string; region_id: string | null; main_character: string | null };

const ROLE = { owner: "群主", admin: "管理员", member: "" } as const;
function when(iso: string) {
  const d = new Date(iso), now = new Date();
  if (d.toDateString() === now.toDateString()) return new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric" }).format(d);
}
const initial = (s: string) => (s || "?").slice(0, 1).toUpperCase();
function hue(id: string) { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
export const Ava = ({ id, name, group }: { id: string; name: string; group?: boolean }) => (
  <span className={`dm-ava ${group ? "grp" : ""}`} style={{ background: `hsl(${hue(id)} 40% 30%)` }} aria-hidden="true">{group ? "群" : initial(name)}</span>
);

/* ═════════ 找人（私聊单选 / 建群多选） ═════════ */
export function PeoplePicker({ multi, exclude = [], onDone, onClose, title, confirm }: {
  multi?: boolean; exclude?: string[]; onDone: (people: Person[], groupTitle?: string) => void; onClose: () => void; title: string; confirm?: string;
}) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Person[]>([]);
  const [picked, setPicked] = useState<Person[]>([]);
  const [gTitle, setGTitle] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal?.(); }, []);
  useEffect(() => {
    if (!q.trim()) { setRes([]); return; }
    const id = setTimeout(() => api<Person[]>(`/api/dm/search?q=${encodeURIComponent(q)}`).then((r) => setRes(r.filter((p) => !exclude.includes(p.id)))).catch(() => {}), 250);
    return () => clearTimeout(id);
  }, [q, exclude]);
  const toggle = (p: Person) => multi ? setPicked((l) => (l.some((x) => x.id === p.id) ? l.filter((x) => x.id !== p.id) : [...l, p])) : onDone([p]);
  return (
    <dialog ref={ref} className="dm-dialog" onClose={onClose} aria-label={title}>
      <div className="spread"><h2>{title}</h2><button className="btn btn-ghost btn-sm" onClick={onClose}>关闭</button></div>
      {multi && confirm === "建群" && <label className="field"><span>群名</span><input className="input" maxLength={40} value={gTitle} onChange={(e) => setGTitle(e.target.value)} placeholder="比如：周四深穴开荒小队" /></label>}
      <label className="field"><span>找玩家</span><input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="昵称或角色名" /></label>
      {picked.length > 0 && <div className="row" style={{ flexWrap: "wrap" }}>{picked.map((p) => <button key={p.id} className="chip" aria-pressed="true" onClick={() => toggle(p)}>{p.display_name} ×</button>)}</div>}
      <div className="dm-people">
        {res.map((p) => (
          <button key={p.id} className="dm-person" onClick={() => toggle(p)} aria-pressed={picked.some((x) => x.id === p.id)}>
            <Ava id={p.id} name={p.display_name} /><span><b>{p.display_name}</b><small className="faint">{p.main_character ?? ""} {p.region_id?.toUpperCase() ?? ""}</small></span>
            {multi && <span className="dm-check">{picked.some((x) => x.id === p.id) ? "✓" : ""}</span>}
          </button>
        ))}
        {q.trim() && res.length === 0 && <p className="small muted">没有找到。对方拉黑了你或你拉黑了对方时也不会显示。</p>}
      </div>
      {multi && <button className="btn btn-primary btn-block" disabled={!picked.length || (confirm === "建群" && !gTitle.trim())} onClick={() => onDone(picked, gTitle.trim())}>{confirm ?? "确定"}{picked.length ? `（${picked.length} 人）` : ""}</button>}
    </dialog>
  );
}

/* ═════════ 会话列表 ═════════ */
export function ChatList() {
  const session = useSession();
  const router = useRouter();
  const path = usePathname();
  const [list, setList] = useState<Conv[] | null>(null);
  const [picker, setPicker] = useState<null | "direct" | "group">(null);
  const load = useCallback(() => api<{ items: Conv[] }>("/api/dm/conversations").then((r) => setList(r.items)).catch(() => setList([])), []);
  useEffect(() => { if (session) load(); }, [session, load]);
  useEffect(() => { const on = () => load(); window.addEventListener("rc:dm", on); window.addEventListener("rc:dm-local", on); return () => { window.removeEventListener("rc:dm", on); window.removeEventListener("rc:dm-local", on); }; }, [load]);
  if (!session) return <div className="empty"><p>登录后就能和其他玩家私聊、建群。</p><Link className="btn btn-primary" href="/login?next=/chats">登录</Link></div>;
  const open = async (people: Person[], gTitle?: string) => {
    try {
      const r = picker === "group"
        ? await api<{ id: string }>("/api/dm/groups", { body: { title: gTitle, member_ids: people.map((p) => p.id) } })
        : await api<{ id: string }>("/api/dm/direct", { body: { user_id: people[0].id } });
      setPicker(null); load(); router.push(`/chats/${r.id}`);
    } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <section className="dm-list" aria-label="会话">
      <div className="spread" style={{ padding: "4px 4px 10px" }}>
        <h1 style={{ margin: 0 }}>聊天</h1>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn btn-sm" onClick={() => setPicker("direct")}>发起私聊</button>
          <button className="btn btn-sm" onClick={() => setPicker("group")}>建群</button>
        </div>
      </div>
      {list === null ? <p className="small muted">加载中…</p> : list.length === 0 ? <p className="small muted" style={{ padding: 8 }}>还没有会话。点「发起私聊」找一位玩家，或「建群」拉几个人。</p> : (
        <ul className="dm-convs">
          {list.map((c) => (
            <li key={c.id}>
              <Link href={`/chats/${c.id}`} className="dm-conv" aria-current={path === `/chats/${c.id}` ? "page" : undefined}>
                <Ava id={c.other_user_id ?? c.id} name={c.title} group={c.kind === "group"} />
                <span className="dm-conv-body">
                  <span className="spread"><b>{c.title}{c.kind === "group" ? <span className="faint small">（{c.member_count}）</span> : null}</b><time className="faint small">{when(c.last_message_at)}</time></span>
                  <span className="spread"><span className="dm-preview">{c.last ? (c.last.kind === "system" ? c.last.body : `${c.kind === "group" && c.last.author ? c.last.author + "：" : ""}${c.last.body || "消息已撤回"}`) : "还没有消息"}</span>
                    {c.unread > 0 && <span className="dm-badge">{c.unread > 99 ? "99+" : c.unread}</span>}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {picker && <PeoplePicker multi={picker === "group"} title={picker === "group" ? "建群" : "发起私聊"} confirm={picker === "group" ? "建群" : undefined} onClose={() => setPicker(null)} onDone={open} />}
    </section>
  );
}

/* ═════════ 会话 ═════════ */
export function Conversation({ id }: { id: string }) {
  const session = useSession();
  const router = useRouter();
  const { refreshDm } = useNotify();
  const [d, setD] = useState<Detail | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [older, setOlder] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [panel, setPanel] = useState(false);
  const [adding, setAdding] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  const read = useCallback(() => api(`/api/dm/conversations/${id}/read`, { method: "POST" }).then(refreshDm).catch(() => {}), [id, refreshDm]);
  const loadDetail = useCallback(() => api<Detail>(`/api/dm/conversations/${id}`).then(setD).catch((e) => setErr(e.message)), [id]);
  const load = useCallback(async () => {
    try {
      const r = await api<{ messages: Msg[]; older_cursor: string | null }>(`/api/dm/conversations/${id}/messages`);
      setMsgs(r.messages); setOlder(r.older_cursor); stick.current = true; read();
    } catch (e) { setErr((e as Error).message); }
  }, [id, read]);
  useEffect(() => { if (session) { loadDetail(); load(); } }, [session, loadDetail, load]);
  useEffect(() => {
    const on = (e: Event) => {
      const x = (e as CustomEvent).detail;
      if (x?.conversation_id !== id) return;
      if (x.removed) { toast("你已被移出这个群聊", true); router.push("/chats"); return; }
      if (x.deleted) { setMsgs((l) => l.map((m) => (m.id === x.message_id ? { ...m, deleted: true, body: "" } : m))); return; }
      if (x.message) {
        setMsgs((l) => (l.some((m) => m.id === x.message.id) ? l : [...l, x.message]));
        if (x.message.kind === "system") loadDetail();
        if (document.visibilityState === "visible") read();
      }
    };
    window.addEventListener("rc:dm", on);
    return () => window.removeEventListener("rc:dm", on);
  }, [id, read, loadDetail, router]);
  useEffect(() => { const el = box.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [msgs.length]);

  if (err && !d) return <div className="empty"><p>{err}</p><Link className="btn" href="/chats">返回聊天</Link></div>;
  if (!d) return <p className="muted" style={{ padding: 16 }}>加载中…</p>;
  const me = session!.id;
  const canManage = d.my_role === "owner" || d.my_role === "admin";
  const other = d.kind === "direct" ? d.members.find((m) => m.id !== me) : null;
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const m = await api<Msg>(`/api/dm/conversations/${id}/messages`, { body: { body: text } });
      stick.current = true; setMsgs((l) => (l.some((x) => x.id === m.id) ? l : [...l, m])); setText("");
      window.dispatchEvent(new Event("rc:dm-local"));
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const act = (p: Promise<unknown>, ok?: string) => p.then(() => { if (ok) toast(ok); loadDetail(); window.dispatchEvent(new Event("rc:dm-local")); }).catch((e) => toast(e.message, true));

  return (
    <section className="dm-conv-view" aria-label={d.title}>
      <header className="dm-head">
        <Link href="/chats" className="btn btn-ghost btn-sm dm-back" aria-label="返回聊天列表">‹</Link>
        <Ava id={other?.id ?? d.id} name={d.title} group={d.kind === "group"} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <b className="dm-title">{d.title}</b>
          <div className="small faint">{d.kind === "group" ? `${d.members.length} 人` : other?.main_character ?? ""}</div>
        </div>
        {d.kind === "direct" && other && <Link className="btn btn-ghost btn-sm" href={`/players/${other.id}`}>信用主页</Link>}
        {d.kind === "direct" && other && (
          <button className="btn btn-ghost btn-sm" onClick={() => confirm(d.i_blocked ? `解除对 ${other.display_name} 的拉黑？` : `拉黑 ${other.display_name}？对方将不能给你发消息，也不能拉你进群。`) &&
            act(api("/api/me/blocks", { body: { user_id: other.id, blocked: !d.i_blocked } }), d.i_blocked ? "已解除拉黑" : "已拉黑")}>{d.i_blocked ? "解除拉黑" : "拉黑"}</button>
        )}
        {d.kind === "group" && <button className="btn btn-sm" aria-expanded={panel} onClick={() => setPanel((v) => !v)}>成员</button>}
      </header>

      <div className="dm-main">
        <div className="dm-msgs" ref={box} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }} aria-live="polite">
          {older && <button className="btn btn-ghost btn-sm" style={{ justifySelf: "center" }} onClick={async () => {
            const r = await api<{ messages: Msg[]; older_cursor: string | null }>(`/api/dm/conversations/${id}/messages?before=${encodeURIComponent(older)}`);
            stick.current = false; setMsgs((l) => [...r.messages, ...l]); setOlder(r.older_cursor);
          }}>加载更早的消息</button>}
          {msgs.length === 0 && <p className="small muted" style={{ textAlign: "center", padding: 24 }}>打个招呼吧。</p>}
          {msgs.map((m) => m.kind === "system" ? <p key={m.id} className="dm-sys">{m.body}</p> : (
            <div key={m.id} className={`dm-bubble-row ${m.mine ? "mine" : ""}`}>
              {!m.mine && <Ava id={m.user_id ?? m.id} name={m.author ?? "?"} />}
              <div className="dm-bubble-wrap">
                {!m.mine && d.kind === "group" && <span className="small faint">{m.author}</span>}
                <div className={`dm-bubble ${m.deleted ? "del" : ""}`}>{m.deleted ? "消息已撤回" : m.body}</div>
                <span className="dm-meta">
                  <time>{when(m.created_at)}</time>
                  {!m.deleted && (m.mine || canManage) && <button onClick={() => confirm(m.mine ? "撤回这条消息？" : "删除这条消息？") && act(api(`/api/dm/messages/${m.id}`, { method: "DELETE" }))}>{m.mine ? "撤回" : "删除"}</button>}
                </span>
              </div>
            </div>
          ))}
        </div>

        {panel && d.kind === "group" && (
          <aside className="dm-members" aria-label="群成员">
            <div className="spread"><b>群成员 {d.members.length}</b>{canManage && <button className="btn btn-sm" onClick={() => setAdding(true)}>拉人</button>}</div>
            {canManage && (
              <button className="btn btn-ghost btn-sm" onClick={() => { const t = prompt("新的群名", d.title); if (t && t.trim()) act(api(`/api/dm/conversations/${id}`, { method: "PATCH", body: { title: t } }), "已改群名"); }}>改群名</button>
            )}
            <ul>
              {d.members.map((m) => (
                <li key={m.id} className="dm-mem">
                  <Ava id={m.id} name={m.display_name} />
                  <span style={{ flex: 1, minWidth: 0 }}><Link className="player-link" href={`/players/${m.id}`}>{m.display_name}</Link>{m.id === me ? "（你）" : ""}
                    {ROLE[m.role] && <span className="role-badge lead" style={{ marginLeft: 6 }}>{ROLE[m.role]}</span>}<br /><small className="faint">{m.main_character ?? ""}</small></span>
                  {m.id !== me && d.my_role === "owner" && m.role !== "owner" && (
                    <button className="btn btn-ghost btn-sm" onClick={() => act(api(`/api/dm/conversations/${id}/members/${m.id}`, { method: "PATCH", body: { admin: m.role !== "admin" } }))}>{m.role === "admin" ? "取消管理员" : "设为管理员"}</button>
                  )}
                  {m.id !== me && m.role !== "owner" && (d.my_role === "owner" || (d.my_role === "admin" && m.role === "member")) && (
                    <button className="btn btn-ghost btn-sm" onClick={() => confirm(`把 ${m.display_name} 移出群聊？`) && act(api(`/api/dm/conversations/${id}/members/${m.id}`, { method: "DELETE" }), "已移出")}>移出</button>
                  )}
                </li>
              ))}
            </ul>
            <button className="btn btn-block" onClick={() => confirm(d.my_role === "owner" ? "退出群聊？群主会转给最早加入的管理员或成员。" : "退出群聊？") &&
              api(`/api/dm/conversations/${id}/leave`, { method: "POST" }).then(() => { window.dispatchEvent(new Event("rc:dm-local")); router.push("/chats"); }).catch((e) => toast(e.message, true))}>退出群聊</button>
          </aside>
        )}
      </div>

      {d.can_send ? (
        <div className="dm-compose">
          <textarea className="input" rows={1} maxLength={1000} value={text} placeholder="发消息…" aria-label="消息内容"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
          <button className="btn btn-primary" disabled={busy || !text.trim()} onClick={send}>发送</button>
        </div>
      ) : <p className="small muted dm-compose">你们之间有拉黑关系，不能发送新消息。</p>}

      {adding && <PeoplePicker multi title="拉人进群" confirm="拉进群" exclude={d.members.map((m) => m.id)} onClose={() => setAdding(false)}
        onDone={(people) => { setAdding(false); act(api(`/api/dm/conversations/${id}/members`, { body: { user_ids: people.map((p) => p.id) } }), "已拉进群"); }} />}
    </section>
  );
}

/** 信用主页上的「发私信」 */
export function MessageButton({ userId }: { userId: string }) {
  const router = useRouter();
  const session = useSession();
  if (!session || session.id === userId) return null;
  return (
    <button className="btn btn-primary" onClick={() => api<{ id: string }>("/api/dm/direct", { body: { user_id: userId } }).then((r) => router.push(`/chats/${r.id}`)).catch((e) => toast(e.message, true))}>发私信</button>
  );
}

/** 「我的」页：谁能私聊我、黑名单 */
export function DmSettings() {
  const [policy, setPolicy] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<{ id: string; display_name: string }[]>([]);
  const load = () => { api<{ dm_policy: string }>("/api/me/dm-policy").then((r) => setPolicy(r.dm_policy)).catch(() => {}); api<typeof blocks>("/api/me/blocks").then(setBlocks).catch(() => {}); };
  useEffect(load, []);
  if (!policy) return null;
  return (
    <section className="panel stack" aria-labelledby="dmset">
      <div><h2 id="dmset">私聊与群聊</h2><p className="small muted">决定谁可以给你发起私聊、把你拉进群。已有的会话不受影响。</p></div>
      <div className="seg" role="radiogroup" aria-label="谁能私聊我">
        {[["everyone", "所有玩家"], ["raidmates", "一起打过团的人"], ["nobody", "不接收"]].map(([k, l]) => (
          <button key={k} role="radio" aria-checked={policy === k} className="chip" aria-pressed={policy === k}
            onClick={() => api("/api/me/dm-policy", { method: "PUT", body: { dm_policy: k } }).then(() => { setPolicy(k); toast("已保存"); }).catch((e) => toast(e.message, true))}>{l}</button>
        ))}
      </div>
      <div>
        <b className="small">黑名单</b>
        {blocks.length === 0 ? <p className="small faint">没有拉黑任何人。</p> : (
          <ul className="dm-blocks">{blocks.map((b) => (
            <li key={b.id} className="spread"><Link className="player-link" href={`/players/${b.id}`}>{b.display_name}</Link>
              <button className="btn btn-ghost btn-sm" onClick={() => api("/api/me/blocks", { body: { user_id: b.id, blocked: false } }).then(load)}>解除</button></li>
          ))}</ul>
        )}
      </div>
    </section>
  );
}

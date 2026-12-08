"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { Empty, ErrorBox } from "@/components/ui";
import { useSession } from "@/components/session";
import { NotificationCard, useNotify, type Item } from "@/components/notifications";
import { NOTIFY_CATEGORIES } from "@/lib/notify-templates";
import { tt } from "@/lib/i18n";

const TABS = ["all", ...NOTIFY_CATEGORIES] as const;

export default function NotificationsPage() {
  const session = useSession();
  const { t, unread, setUnread, locale, feed } = useNotify();
  const [tab, setTab] = useState<(typeof TABS)[number]>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (after: string | null) => {
    setBusy(true);
    try {
      const q = new URLSearchParams({ category: tab, limit: "20", locale, ...(unreadOnly ? { unread: "1" } : {}), ...(after ? { cursor: after } : {}) });
      const r = await api(`/api/notifications?${q}`);
      setItems((l) => (after && l ? [...l, ...r.items] : r.items));
      setCursor(r.next_cursor);
      setUnread(r.unread);
      setError(null);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }, [tab, unreadOnly, locale, setUnread]);

  useEffect(() => { if (session) { setItems(null); load(null); } }, [session, load]);
  // 新消息实时插到列表顶部（符合当前筛选时）
  useEffect(() => {
    if (!feed || !items) return;
    if (tab !== "all" && feed.category !== tab) return;
    setItems((l) => (l && !l.some((x) => x.id === feed.id) ? [feed, ...l] : l));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed]);

  if (!session) return <Empty action={<Link className="btn btn-primary" href="/login?next=/notifications">{tt("登录")}</Link>}>{t.login}</Empty>;
  const patch = (id: string) => (p: Partial<Item> | null) =>
    setItems((l) => l && (p ? l.map((x) => (x.id === id ? { ...x, ...p } : x)).filter((x) => !(unreadOnly && x.read && x.id !== id)) : l.filter((x) => x.id !== id)));
  const markAll = async () => {
    const r = await api("/api/notifications/read", { body: tab === "all" ? { all: true } : { all: true, category: tab } });
    setUnread(r.unread);
    setItems((l) => (unreadOnly ? [] : l?.map((x) => ({ ...x, read: true })) ?? l));
  };
  const count = (k: string) => (k === "all" ? unread.total : unread.by_category[k as keyof typeof unread.by_category] ?? 0);

  return (
    <>
      <header className="page-head">
        <div><h1>{t.title}</h1><p>{t.sub}</p></div>
        <div className="row">
          <label className="row small muted" style={{ gap: 6 }}>
            <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />{t.unreadOnly}
          </label>
          <button className="btn btn-sm" onClick={markAll} disabled={!count(tab)}>{t.markAll}</button>
        </div>
      </header>
      <div className="ntabs" role="tablist" aria-label={t.title}>
        {TABS.map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {t[k]}{count(k) > 0 && <span className="num">{count(k) > 99 ? "99+" : count(k)}</span>}
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {items?.length === 0 && <Empty>{unreadOnly ? t.emptyUnread : t.empty}</Empty>}
      <div className="nlist" hidden={!items?.length}>
        {items?.map((it) => <NotificationCard key={it.id} item={it} onChange={patch(it.id)} />)}
      </div>
      {cursor && <button className="btn btn-block" style={{ marginTop: 12 }} disabled={busy} onClick={() => load(cursor)}>{t.more}</button>}
    </>
  );
}

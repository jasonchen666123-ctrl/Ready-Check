"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api, toast, useDictionary } from "@/lib/client";
import type { Dictionary } from "@/lib/constants";
import { useRegionId, useSession } from "@/components/session";
import { nm, nms, tt } from "@/lib/i18n";

/** 不需要大区的页面：登录、注册、找回密码、选大区本身 */
const OPEN_PATHS = ["/login", "/signup", "/forgot-password", "/update-password", "/auth", "/onboarding"];

/**
 * 首次登录（或注册后）必须先选大区，才能进入大厅。
 * 已登录但资料里没有大区 → 显示选择页；游客在找团页选择（写 cookie）。
 */
export function RegionGate({ children }: { children: React.ReactNode }) {
  const session = useSession();
  const regionId = useRegionId();
  const path = usePathname();
  if (session && !regionId && !OPEN_PATHS.some((p) => path === p || path.startsWith(p + "/"))) {
    return <RegionChooser required />;
  }
  return <>{children}</>;
}

/** 大区选择：只显示后台开放的大区 */
export function RegionChooser({ required = false, onDone }: { required?: boolean; onDone?: () => void }) {
  const dict = useDictionary();
  const current = useRegionId();
  const session = useSession();
  const [busy, setBusy] = useState<string | null>(null);

  async function choose(id: string) {
    if (id === current) return onDone?.();
    setBusy(id);
    try {
      await api("/api/region", { body: { region_id: id } });
      // 整页刷新：大厅、角色、字典都按新大区重新加载
      window.location.reload();
    } catch (e) {
      toast((e as Error).message, true);
      setBusy(null);
    }
  }

  return (
    <section className="region-chooser" aria-labelledby="region-title">
      <h1 id="region-title">{required ? tt("先选择你的大区") : tt("切换大区")}</h1>
      <p className="region-note">{tt("这里是《魔兽世界》无限（World of Warcraft Forever）的大区，不是正式服或怀旧服。")}</p>
      <p className="muted">
        {required
          ? tt("找团大厅只显示这个大区的区服和活动。选择会保存在账号里，换手机或电脑登录也不用重选。")
          : tt("切换后，大厅只显示新大区的区服和活动；其他大区的角色会保留，切回来就能看到。")}
      </p>
      <div className="region-grid" role="list">
        {(dict?.regions ?? []).map((g) => {
          const realms = dict!.realms.filter((r) => r.region_id === g.id);
          return (
            <button
              key={g.id} role="listitem" className="region-option" aria-pressed={g.id === current}
              disabled={!!busy} onClick={() => choose(g.id)}
            >
              <span className="region-code num">{g.name_en}</span>
              <span className="region-name">{nm(g)}</span>
              <span className="region-realms small">{realms.map((r) => nm(r)).join(" · ")}</span>
              {busy === g.id && <span className="small muted">{tt("正在保存…")}</span>}
            </button>
          );
        })}
        {!dict && <p className="muted">{tt("加载大区…")}</p>}
      </div>
      {!session && required && <p className="small faint">{tt("游客的选择保存在这台设备上；登录后会保存到账号。")}</p>}
    </section>
  );
}

/** 顶部显示的当前大区 */
export function RegionBadge({ compact = false }: { compact?: boolean }) {
  const dict = useDictionary();
  const regionId = useRegionId();
  const g = dict?.regions.find((x) => x.id === regionId);
  if (!regionId) return null;
  return (
    <Link href="/me#region" className="region-badge" title={tt("切换大区")}>
      <span className="num">{g?.name_en ?? regionId.toUpperCase()}</span>
      {!compact && <span>{nms(g) ?? ""}</span>}
    </Link>
  );
}

type Realm = Dictionary["realms"][number];

/**
 * 区服选择：只列当前大区下开放的区服，可搜索（中文、英文、规则集）。
 * allLabel 不为空时提供「全部区服」选项。
 */
export function RealmPicker({
  dict,
  regionId,
  value,
  onChange,
  label = tt("区服"),
  allLabel,
  disabled,
  locked,
  error,
}: {
  dict: Dictionary | null;
  regionId: string | null;
  value: string;
  onChange: (v: string) => void;
  label?: string;
  allLabel?: string;
  disabled?: boolean;
  /** 锁定在某个区服（报名补角色时） */
  locked?: boolean;
  error?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const realms = useMemo(() => (dict?.realms ?? []).filter((r) => r.region_id === regionId), [dict, regionId]);
  const rs = Object.fromEntries((dict?.rulesets ?? []).map((r) => [r.id, r]));
  const text = (r: Realm) => `${nm(r)} ${r.name_en} ${nm(rs[r.ruleset_id]) ?? ""} ${rs[r.ruleset_id]?.name_en ?? ""}`.toLowerCase();
  const shown = realms.filter((r) => !q.trim() || text(r).includes(q.trim().toLowerCase()));
  const options: { id: string; label: string; sub?: string }[] = [
    ...(allLabel && !q.trim() ? [{ id: "", label: allLabel }] : []),
    ...shown.map((r) => ({ id: r.id, label: nm(r), sub: r.name_en !== nm(r) ? r.name_en : undefined })),
  ];
  const cur = realms.find((r) => r.id === value);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  function pick(v: string) {
    onChange(v);
    setOpen(false);
    setQ("");
  }

  return (
    <div className="field realm-picker" ref={box}>
      <span id={`${id}-l`}>{label}</span>
      <button
        type="button" className="input realm-trigger" aria-haspopup="listbox" aria-expanded={open}
        aria-labelledby={`${id}-l`} disabled={disabled || locked || !regionId}
        onClick={() => { setOpen((o) => !o); setHi(0); }}
      >
        <span>{cur ? nm(cur) : value ? value : allLabel ?? tt("选择区服")}</span>
        {!locked && <span aria-hidden className="faint">▾</span>}
      </button>
      {open && (
        <div className="realm-pop panel">
          <input
            autoFocus className="input" type="search" placeholder={tt("搜索区服（如 PvP、角色扮演、Normal）")}
            value={q} aria-label={tt("搜索区服")} aria-controls={`${id}-list`}
            onChange={(e) => { setQ(e.target.value); setHi(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, options.length - 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
              if (e.key === "Enter" && options[hi]) { e.preventDefault(); pick(options[hi].id); }
              if (e.key === "Escape") setOpen(false);
            }}
          />
          <ul role="listbox" id={`${id}-list`} aria-labelledby={`${id}-l`}>
            {options.map((o, i) => (
              <li
                key={o.id || "all"} role="option" aria-selected={o.id === value}
                className={i === hi ? "hi" : undefined}
                onMouseEnter={() => setHi(i)} onMouseDown={(e) => { e.preventDefault(); pick(o.id); }}
              >
                <span>{o.label}</span>
                {o.sub && <span className="faint small">{o.sub}</span>}
              </li>
            ))}
            {!options.length && <li className="faint small" aria-disabled>{tt("没有匹配的区服")}</li>}
          </ul>
        </div>
      )}
      {error && <span className="error-text">{error}</span>}
    </div>
  );
}

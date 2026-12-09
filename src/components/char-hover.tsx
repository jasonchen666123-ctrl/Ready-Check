"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { api, useDictionary } from "@/lib/client";
import { intlLocale, nm, tt } from "@/lib/i18n";

type Raid = { name: string; bosses_killed: number; bosses_total: number; full_clears: number; boss_kills: number; last_kill: string | null };
type Detail = {
  binding: string | null; unique: string | null; inventory_type: string | null; subclass: string | null;
  armor: string | null; damage: string | null; speed: string | null; dps: string | null;
  stats: { text: string; bonus: boolean; negative: boolean }[];
  spells: string[]; requirements: string[]; durability: string | null; description: string | null;
  set: { name: string; items: { name: string; equipped: boolean }[]; effects: { text: string; active: boolean }[] } | null;
};
type Item = { id?: number | null; slot: string; name: string; quality: string | null; item_level: number | null; enchants: string[]; icon?: string | null; detail?: Detail };
type Data = {
  name: string; surname: string | null; level: number; item_level: number | null; synced_at: string | null;
  source: "self" | "blizzard"; raids?: Raid[]; equipment?: Item[]; fetched_at?: string; partial?: boolean;
  item_level_known?: number; item_level_slots?: number;
};

// 同一页面里多次悬停同一个角色只请求一次
const cache = new Map<string, Promise<Data>>();
function load(id: string) {
  let p = cache.get(id);
  if (!p) {
    p = api(`/api/characters/${id}/armory`);
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

// 最近一次是手指还是鼠标（触屏上不按“移开鼠标”关卡片）
let lastPointer: string = "mouse";
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", (e) => { lastPointer = e.pointerType; }, true);
  document.addEventListener("touchstart", () => { lastPointer = "touch"; }, { capture: true, passive: true });
}

const QUALITY: Record<string, string> = {
  POOR: "#9d9d9d", COMMON: "#e6e6e6", UNCOMMON: "#1eff00", RARE: "#4da3ff", EPIC: "#b872ff", LEGENDARY: "#ff8000", ARTIFACT: "#e6cc80",
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * 鼠标悬停在角色名上 0.35 秒后，弹出这个角色的副本经验和装备（来自暴雪）。
 * 键盘聚焦也会弹出；触屏设备上长按名字。characterId 为空时只显示名字。
 */
export function CharHover({ characterId, children, synced, verified, inButton = false }: { characterId?: string | null; children: ReactNode; synced?: boolean; /** 已通过暴雪账号认证：名字后面打勾 */ verified?: boolean; /** 在按钮里时不单独接收键盘焦点 */ inButton?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mark = verified ? <VerifiedMark /> : null;
  if (!characterId) return <>{children}{mark}</>;

  const show = () => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(true), 350); };
  // 触屏上手指点一下也会触发“移开/失去焦点”，会把卡片关掉；触屏只靠点外面、滚动页面来关
  const hide = () => { if (lastPointer === "touch") return; if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(false), 150); };

  return (
    <span ref={ref} className={`char-hover ${synced ? "is-synced" : ""}`} tabIndex={inButton ? undefined : 0}
      onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
      onTouchStart={show} onTouchEnd={() => { if (timer.current) clearTimeout(timer.current); }}
      onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
      // 触屏上名字在按钮里时：点名字是看装备，不触发外面那行（选人、移替补）
      onClick={inButton ? (e) => { if (lastPointer === "touch") { e.stopPropagation(); e.preventDefault(); setOpen(true); } } : undefined}>
      {children}{mark}
      {open && <Card id={characterId} anchor={ref.current} onEnter={() => timer.current && clearTimeout(timer.current)} onLeave={hide} onClose={() => setOpen(false)} />}
    </span>
  );
}

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

function Card({ id, anchor, onEnter, onLeave, onClose }: { id: string; anchor: HTMLElement | null; onEnter: () => void; onLeave: () => void; onClose: () => void }) {
  const dict = useDictionary();
  const [data, setData] = useState<Data | null>(null);
  const [openItem, setOpenItem] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    let alive = true;
    load(id).then((d) => alive && setData(d)).catch((e) => alive && setError((e as Error).message));
    return () => { alive = false; };
  }, [id]);

  // 放在名字下方；下方放不下就放上方，左右不超出屏幕
  useLayoutEffect(() => {
    if (!anchor || !box.current) return;
    const a = anchor.getBoundingClientRect();
    const b = box.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(a.left, window.innerWidth - b.width - 8));
    const below = a.bottom + 6;
    const top = below + b.height > window.innerHeight - 8 ? Math.max(8, a.top - b.height - 6) : below;
    setPos({ left, top });
  }, [anchor, data, error, openItem]);

  // 页面滚动时关掉；卡片自己里面滑动（手机上看装备）不关。点卡片和名字以外的地方也关掉（手机上没有“移开鼠标”）
  useEffect(() => {
    const inside = (t: EventTarget | null) => t instanceof Node && (!!box.current?.contains(t) || !!anchor?.contains(t));
    const off = (e: Event) => { if (!inside(e.target)) onClose(); };
    window.addEventListener("scroll", off, true);
    document.addEventListener("pointerdown", off, true);
    return () => { window.removeEventListener("scroll", off, true); document.removeEventListener("pointerdown", off, true); };
  }, [onClose, anchor]);

  const instanceName = (raw: string) => {
    const hit = dict?.instances.find((i) => norm(i.name_en) === norm(raw) || norm(raw).includes(norm(i.name_en)));
    return hit ? nm(hit) : raw;
  };
  const date = (s: string | null) => (s ? new Intl.DateTimeFormat(intlLocale(), { month: "numeric", day: "numeric" }).format(new Date(s)) : "");
  const ago = (s?: string) => {
    if (!s) return "";
    const m = Math.max(0, Math.round((Date.now() - new Date(s).getTime()) / 60000));
    return m < 1 ? tt("刚刚") : tt("{0} 分钟前", m);
  };

  const body = (
    <div ref={box} className="char-card" role="tooltip" onMouseEnter={onEnter} onMouseLeave={onLeave}
      // 卡片挂在 body 上，但 React 事件仍会顺着组件树冒泡：不拦住的话，点卡片里的装备会触发外面那行的按钮（比如把玩家改成替补）
      onClick={stop} onPointerDown={stop} onMouseDown={stop} onTouchStart={stop} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") onClose(); }}
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }}>
      {!data && !error && <div className="small muted">{tt("正在读取…")}</div>}
      {error && <div className="small" style={{ color: "#ff9b8a" }}>{error}</div>}
      {data && (
        <>
          <div className="cc-head">
            <b>{data.surname ? `${data.name} ${data.surname}` : data.name}</b>
            <span className="small muted">{tt("{0} 级", data.level)}</span>
          </div>
          {data.item_level != null && (
            <div className="cc-ilvl">
              <span className="num">{data.item_level}</span>
              <span className="small muted">
                {tt("平均装等")}
                {data.item_level_slots && data.item_level_known != null && data.item_level_known < data.item_level_slots
                  ? tt("（{0}/{1} 件查到装等）", data.item_level_known, data.item_level_slots) : ""}
              </span>
            </div>
          )}
          {data.source === "self" ? (
            <p className="small muted">{tt("这个角色是自填资料，没有从暴雪同步过，看不到副本经验和装备。")}</p>
          ) : (
            <>
              <div className="cc-sec">{tt("副本经验")}</div>
              {data.raids?.length ? (
                <ul className="cc-raids">
                  {data.raids.slice(0, 6).map((r) => (
                    <li key={r.name}>
                      <span className="nm">{instanceName(r.name)}</span>
                      <span className="small">
                        {r.bosses_total ? tt("{0}/{1} 首领", r.bosses_killed, r.bosses_total) : ""}
                        {r.full_clears > 0 ? tt(" · 全通 {0} 次", r.full_clears) : tt(" · 共击杀首领 {0} 次", r.boss_kills)}
                        {r.last_kill ? tt(" · 最近 {0}", date(r.last_kill)) : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="small muted">{tt("暴雪记录里还没有团本击杀。")}</p>
              )}
              <div className="cc-sec">{tt("当前装备")}</div>
              {data.equipment?.length ? (
                <ul className="cc-gear">
                  {data.equipment.map((it, i) => {
                    const on = openItem === i;
                    return (
                      <li key={i} className={on ? "on" : ""}>
                        <button type="button" className="cc-gear-row" aria-expanded={on} title={tt("点开看装备资料")}
                          onClick={() => setOpenItem(on ? null : i)}>
                          <ItemIcon src={it.icon} quality={it.quality} size={20} />
                          <span className="slot">{it.slot}</span>
                          <span className="item" style={{ color: QUALITY[it.quality ?? ""] ?? undefined }}>{it.name}</span>
                          {it.item_level ? <span className="il num" title={tt("物品等级")}>{tt("装等 {0}", it.item_level)}</span> : <span className="il faint" title={tt("暂时查不到这件装备的装等")}>—</span>}
                          {it.enchants.length > 0 && <span className="ench">{it.enchants.join(" · ")}</span>}
                        </button>
                        {on && <ItemTip it={it} />}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="small muted">{tt("暂时读不到装备。")}</p>
              )}
              <div className="cc-foot small faint">
                {tt("数据来自暴雪 · {0}", ago(data.fetched_at))}
                {data.partial ? tt(" · 部分数据暂时读不到") : ""}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
  return typeof document !== "undefined" ? createPortal(body, document.body) : null;
}

function ItemIcon({ src, quality, size }: { src?: string | null; quality: string | null; size: number }) {
  const [bad, setBad] = useState(false);
  const border = QUALITY[quality ?? ""] ?? "rgba(255,255,255,.25)";
  return (
    <span className="cc-icon" style={{ width: size, height: size, borderColor: border }} aria-hidden>
      {src && !bad ? <img src={src} alt="" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} /> : null}
    </span>
  );
}

/** 点开一件装备：像游戏里的鼠标提示那样列出这件装备的资料 */
function ItemTip({ it }: { it: Item }) {
  const d = it.detail;
  const line = (t: string | null | undefined, cls = "") => (t ? <div className={cls}>{t}</div> : null);
  return (
    <div className="cc-tip">
      <ItemIcon src={it.icon} quality={it.quality} size={44} />
      <div className="cc-tip-body">
        <div className="cc-tip-name" style={{ color: QUALITY[it.quality ?? ""] ?? undefined }}>{it.name}</div>
        {it.item_level ? <div className="gold">{tt("物品等级 {0}", it.item_level)}</div> : null}
        {d ? (
          <>
            {line(d.binding)}
            {line(d.unique)}
            {(d.inventory_type || d.subclass) && <div className="two"><span>{d.inventory_type}</span><span>{d.subclass}</span></div>}
            {(d.damage || d.speed) && <div className="two"><span>{d.damage}</span><span>{d.speed}</span></div>}
            {line(d.dps)}
            {line(d.armor)}
            {d.stats.map((st, k) => <div key={k} className={st.bonus ? "green" : st.negative ? "red" : ""}>{st.text}</div>)}
            {it.enchants.map((e, k) => <div key={`e${k}`} className="green">{e}</div>)}
            {line(d.durability)}
            {d.requirements.map((r, k) => <div key={`r${k}`}>{r}</div>)}
            {d.spells.map((sp, k) => <div key={`s${k}`} className="green">{sp}</div>)}
            {d.set && (
              <div className="cc-tip-set">
                <div className="gold">{d.set.name}</div>
                {d.set.items.map((x, k) => <div key={k} className={x.equipped ? "set-on" : "faint"}>{x.name}</div>)}
                {d.set.effects.map((x, k) => <div key={`f${k}`} className={x.active ? "green" : "faint"}>{x.text}</div>)}
              </div>
            )}
            {line(d.description, "gold")}
          </>
        ) : <div className="faint">{tt("暂时没有这件装备的详细资料。")}</div>}
      </div>
    </div>
  );
}

/** 暴雪认证标记：角色归属已通过战网账号证明 */
export function VerifiedMark() {
  return (
    <span className="bnet-ok" title={tt("已通过暴雪账号认证")} aria-label={tt("已通过暴雪账号认证")} role="img">
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden><path d="M8 1l1.8 1.3 2.2-.1.7 2.1 1.8 1.3-.7 2.1.7 2.1-1.8 1.3-.7 2.1-2.2-.1L8 15l-1.8-1.3-2.2.1-.7-2.1-1.8-1.3.7-2.1-.7-2.1 1.8-1.3.7-2.1 2.2.1z" fill="#4d94ff"/><path d="M5.2 8.2l1.9 1.9 3.8-4" stroke="#fff" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>
    </span>
  );
}

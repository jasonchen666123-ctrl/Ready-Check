"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, lookup, useDictionary } from "@/lib/client";
import { Empty, ErrorBox, LocalTime } from "@/components/ui";
import { PlayerLink } from "@/components/reputation";
import { useSession } from "@/components/session";
import { nm, tt } from "@/lib/i18n";

type Stats = any;

/** 一个数字 + 一行说明 */
function Tile({ value, label, sub, tone }: { value: number | string; label: string; sub?: string; tone?: "warn" | "ok" }) {
  return (
    <div className={`mon-tile ${tone ? `is-${tone}` : ""}`}>
      <div className="v num">{value}</div>
      <div className="l">{label}</div>
      {sub && <div className="s small faint">{sub}</div>}
    </div>
  );
}

/** 14 天趋势：每个指标一张小柱状图，各自的刻度（不同量级不放在同一根轴上） */
function Spark({ title, data, k }: { title: string; data: { day: string; [x: string]: any }[]; k: string }) {
  const max = Math.max(1, ...data.map((d) => d[k]));
  const total = data.reduce((a, d) => a + d[k], 0);
  return (
    <figure className="mon-spark">
      <figcaption><span>{title}</span><b className="num">{total}</b></figcaption>
      <div className="bars" role="img" aria-label={tt("{0}，近 14 天共 {1}", title, total)}>
        {data.map((d) => (
          <div key={d.day} className="bar" title={`${d.day}: ${d[k]}`}>
            <i style={{ height: `${(d[k] / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="axis small faint"><span>{data[0]?.day}</span><span>{tt("最高 {0}", max)}</span><span>{data[data.length - 1]?.day}</span></div>
    </figure>
  );
}

/** 横向条：分布（大区、团本） */
function Dist({ rows }: { rows: { label: string; value: number; note?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="mon-dist">
      {rows.map((r) => (
        <div key={r.label} className="row-d">
          <span className="lb">{r.label}</span>
          <span className="track"><i style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="num vv">{r.value}{r.note ? <span className="small faint"> {r.note}</span> : null}</span>
        </div>
      ))}
    </div>
  );
}

function fmtUptime(s: number) {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? tt("{0} 天 {1} 小时", d, h) : h ? tt("{0} 小时 {1} 分", h, m) : tt("{0} 分钟", m);
}

export default function MonitorPage() {
  const session = useSession();
  const dict = useDictionary();
  const L = lookup(dict);
  const [s, setS] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api("/api/admin/stats").then((x) => { setS(x); setError(null); }).catch((e) => setError(e.message));
  useEffect(() => {
    if (!session?.isAdmin) return;
    load();
    const t = setInterval(load, 60_000); // 每分钟自动刷新
    return () => clearInterval(t);
  }, [session]);
  if (!session?.isAdmin) return <Empty>{tt("需要管理员权限。")}</Empty>;

  const regionName = (id: string) => (id === "-" ? tt("未选大区") : nm(dict?.regions.find((g) => g.id === id)) ?? id.toUpperCase());
  const openMod = s ? s.moderation.event_reports + s.moderation.review_reports + s.moderation.feedback : 0;

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{tt("运行数据")}</h1>
          <p>{tt("网站的用户、活动、报名和服务器状态。每分钟自动刷新。")}{s && <> {tt("更新于")} <LocalTime value={s.generated_at} /></>}</p>
        </div>
        <div className="row">
          <button className="btn btn-sm" onClick={load}>{tt("刷新")}</button>
          <Link className="btn btn-sm" href="/admin">{tt("举报与评价审核")}</Link>
          <Link className="btn btn-sm" href="/admin/feedback">{tt("测试反馈")}</Link>
        </div>
      </header>
      <ErrorBox error={error} />
      {!s && !error && <p className="muted">{tt("加载中…")}</p>}
      {s && (
        <div className="stack" style={{ gap: 16 }}>
          <section className="mon-grid">
            <Tile value={s.users.total} label={tt("注册用户")} sub={tt("24 小时新增 {0} · 7 天新增 {1}", s.users.new_24h, s.users.new_7d)} />
            <Tile value={s.events.upcoming} label={tt("招募中的团")} sub={tt("进行中 {0} · 草稿 {1}", s.events.running, s.events.drafts)} />
            <Tile value={s.signups.new_24h} label={tt("24 小时报名")} sub={tt("7 天 {0} · 待审核 {1}", s.signups.new_7d, s.signups.pending)} />
            <Tile value={s.chars.total} label={tt("角色")} sub={tt("暴雪同步 {0}（{1}%）", s.chars.synced, s.chars.total ? Math.round((s.chars.synced / s.chars.total) * 100) : 0)} />
            <Tile value={openMod} label={tt("待处理")} tone={openMod ? "warn" : "ok"}
              sub={tt("活动举报 {0} · 评价申诉 {1} · 反馈 {2}", s.moderation.event_reports, s.moderation.review_reports, s.moderation.feedback)} />
          </section>

          <section className="panel">
            <div className="section-title" style={{ marginTop: 0 }}>{tt("近 14 天（UTC）")}</div>
            <div className="mon-sparks">
              <Spark title={tt("新用户")} data={s.trend} k="users" />
              <Spark title={tt("新建活动")} data={s.trend} k="events" />
              <Spark title={tt("新报名")} data={s.trend} k="signups" />
            </div>
          </section>

          <div className="grid2">
            <section className="panel">
              <div className="section-title" style={{ marginTop: 0 }}>{tt("用户所在大区")}</div>
              <Dist rows={s.byRegion.map((r: any) => ({ label: regionName(r.region), value: r.users }))} />
            </section>
            <section className="panel">
              <div className="section-title" style={{ marginTop: 0 }}>{tt("近 30 天各团本活动数")}</div>
              {s.byInstance.length
                ? <Dist rows={s.byInstance.map((r: any) => ({ label: nm(L.inst[r.id]) ?? r.id, value: r.events, note: tt("· 报名 {0}", r.signups) }))} />
                : <p className="small muted">{tt("近 30 天没有活动。")}</p>}
            </section>
          </div>

          <div className="grid2">
            <section className="panel">
              <div className="section-title" style={{ marginTop: 0 }}>{tt("活动与报名")}</div>
              <dl className="kv mon-kv">
                <dt>{tt("活动总数")}</dt><dd className="num">{s.events.total}</dd>
                <dt>{tt("7 天内新建")}</dt><dd className="num">{s.events.created_7d}</dd>
                <dt>{tt("7 天内结束")}</dt><dd className="num">{s.events.completed_7d}</dd>
                <dt>{tt("7 天内取消")}</dt><dd className="num">{s.events.cancelled_7d}</dd>
                <dt>{tt("被隐藏")}</dt><dd className="num">{s.events.hidden}</dd>
                <dt>{tt("报名总数")}</dt><dd className="num">{s.signups.total}</dd>
                <dt>{tt("已录取 / 替补")}</dt><dd className="num">{s.signups.accepted} / {s.signups.bench}</dd>
                <dt>{tt("7 天内评价")}</dt><dd className="num">{s.moderation.reviews_7d}</dd>
              </dl>
            </section>
            <section className="panel">
              <div className="section-title" style={{ marginTop: 0 }}>{tt("消息与通知（24 小时）")}</div>
              <dl className="kv mon-kv">
                <dt>{tt("团队聊天消息")}</dt><dd className="num">{s.messages.raid_chat_24h}</dd>
                <dt>{tt("私信和群聊消息")}</dt><dd className="num">{s.messages.dm_24h}</dd>
                <dt>{tt("会话总数")}</dt><dd className="num">{s.messages.conversations}</dd>
                {s.notifications && <>
                  <dt>{tt("站内通知")}</dt><dd className="num">{s.notifications.created_24h}</dd>
                  <dt>{tt("推送排队")}</dt><dd className="num">{s.notifications.deliveries_queued}</dd>
                  <dt>{tt("推送失败")}</dt><dd className={`num ${s.notifications.deliveries_failed_24h ? "warn-text" : ""}`}>{s.notifications.deliveries_failed_24h}</dd>
                  <dt>{tt("开启推送的设备")}</dt><dd className="num">{s.notifications.push_devices}</dd>
                </>}
              </dl>
            </section>
          </div>

          <div className="grid2">
            <section className="panel">
              <div className="section-title" style={{ marginTop: 0 }}>{tt("最新注册")}</div>
              <div className="list">
                {s.recentUsers.map((u: any) => (
                  <div key={u.id} className="spread small">
                    <PlayerLink id={u.id} name={u.display_name} />
                    <span className="faint">{regionName(u.region_id ?? "-")} · <LocalTime value={u.created_at} /></span>
                  </div>
                ))}
              </div>
            </section>
            <section className="panel">
              <div className="section-title" style={{ marginTop: 0 }}>{tt("近 30 天最活跃的团长")}</div>
              {s.topLeaders.length ? (
                <div className="list">
                  {s.topLeaders.map((u: any) => (
                    <div key={u.id} className="spread small"><PlayerLink id={u.id} name={u.display_name} /><span className="num">{tt("{0} 个团", u.events)}</span></div>
                  ))}
                </div>
              ) : <p className="small muted">{tt("近 30 天没有活动。")}</p>}
            </section>
          </div>

          <section className="panel">
            <div className="section-title" style={{ marginTop: 0 }}>{tt("服务器")}</div>
            <dl className="kv mon-kv">
              <dt>{tt("数据库响应")}</dt><dd className={`num ${s.system.db_latency_ms > 200 ? "warn-text" : ""}`}>{s.system.db_latency_ms} ms</dd>
              {s.system.db_bytes != null && <><dt>{tt("数据库大小")}</dt><dd className="num">{(s.system.db_bytes / 1048576).toFixed(1)} MB</dd></>}
              <dt>{tt("已运行")}</dt><dd>{fmtUptime(s.system.uptime_s)}</dd>
              <dt>{tt("内存")}</dt><dd className="num">{s.system.memory_mb} MB</dd>
              <dt>{tt("版本")}</dt><dd>{[s.system.version, s.system.commit].filter(Boolean).join(" · ") || "-"}</dd>
              <dt>{tt("暴雪接口")}</dt><dd>{s.system.blizzard ? tt("已配置") : tt("未配置")}</dd>
              <dt>{tt("手机推送")}</dt><dd>{s.system.push ? tt("已配置") : tt("未配置")}</dd>
            </dl>
            <p className="small faint" style={{ marginTop: 8 }}>{tt("错误日志和流量在 Railway 后台查看；数据库用量在 Supabase 后台查看。")}</p>
          </section>
        </div>
      )}
    </>
  );
}

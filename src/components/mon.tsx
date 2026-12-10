"use client";
import { tt } from "@/lib/i18n";

/** 一个数字 + 一行说明 */
export function Tile({ value, label, sub, tone }: { value: number | string; label: string; sub?: string; tone?: "warn" | "ok" }) {
  return (
    <div className={`mon-tile ${tone ? `is-${tone}` : ""}`}>
      <div className="v num">{value}</div>
      <div className="l">{label}</div>
      {sub && <div className="s small faint">{sub}</div>}
    </div>
  );
}

/** 14 天趋势：每个指标一张小柱状图，各自的刻度（不同量级不放在同一根轴上） */
export function Spark({ title, data, k }: { title: string; data: { day: string; [x: string]: any }[]; k: string }) {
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


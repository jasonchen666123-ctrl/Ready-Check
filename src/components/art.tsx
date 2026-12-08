"use client";
import { useId } from "react";
import { ART, GENERIC_ICON, GENERIC_SCENE, ICONS, ICON_ART, SCENES } from "@/lib/art-data";

/** 图片版本号：换了图标或团本图就改这里，浏览器缓存会立刻失效（图片本身缓存一天） */
const ASSET_V = "20261208d";
const v = (src: string) => `${src}?v=${ASSET_V}`;

/** 团本场景：有正式插画用图片（详情页桌面 / 手机两种裁切），否则用矢量场景 */
export function Scene({ instanceId, kind = "list" }: { instanceId: string; kind?: "list" | "detail" }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const art = ART[instanceId];
  if (art) {
    return (
      <div className="scene">
        {kind === "detail" ? (
          <>
            <img className="img-d" src={v(art.detail)} alt="" style={{ objectPosition: art.pos }} decoding="async" />
            <img className="img-m" src={v(art.mobile)} alt="" decoding="async" />
          </>
        ) : (
          <img src={v(art.list)} alt="" style={{ objectPosition: art.pos }} loading="lazy" decoding="async" />
        )}
      </div>
    );
  }
  // 同页多张矢量场景时，给渐变 id 加唯一后缀，避免互相覆盖
  const svg = (SCENES[instanceId] ?? SCENES[SCENE_ALIAS[instanceId]] ?? GENERIC_SCENE)
    .replace(/id="(\w+)"/g, `id="$1-${uid}"`)
    .replace(/url\(#(\w+)\)/g, `url(#$1-${uid})`);
  return <div className="scene" dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** 没有专属场景的团本可以借用同一地点的矢量场景（目前没有） */
const SCENE_ALIAS: Record<string, string> = {};

export const hasArt = (instanceId: string) => !!ART[instanceId];

/** 团本图标 */
export function RaidIcon({ instanceId, className = "" }: { instanceId: string; className?: string }) {
  const src = ICON_ART[instanceId] && v(ICON_ART[instanceId]);
  if (src) return <span className={`icon art ${className}`}><img src={src} alt="" decoding="async" /></span>;
  return (
    <span className={`icon ${className}`}>
      <svg viewBox="0 0 24 24" aria-hidden dangerouslySetInnerHTML={{ __html: ICONS[instanceId] ?? GENERIC_ICON }} />
    </span>
  );
}

/** 专精 / 职业 / 职责图标（与演示版同一套，取自用户提供的截图） */
const SPEC_ALIAS: Record<string, string> = { "druid-balance": "druid-bal" };
export function specIconKey(specId: string | null | undefined, classId?: string, role?: string) {
  if (specId === "druid-feral" && role === "tank") return "druid-feral-tank";
  if (specId) return SPEC_ALIAS[specId] ?? specId;
  return classId ? `cls-${classId}` : "";
}
export function WowIcon({ k, className = "wi" }: { k: string; className?: string }) {
  if (!k) return null;
  return <img className={className} src={v(`/wi/${k}.webp`)} alt="" aria-hidden onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />;
}
export function SpecIcon({ specId, classId, role, inline }: { specId?: string | null; classId?: string; role?: string; inline?: boolean }) {
  return <WowIcon k={specIconKey(specId, classId, role)} className={inline ? "wi in" : "wi"} />;
}
export function RoleIcon({ role }: { role: "tank" | "healer" | "dps" | "ranged" | "melee" }) {
  return <WowIcon k={`role-${role}`} className="wi role" />;
}

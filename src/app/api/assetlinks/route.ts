import { NextResponse } from "next/server";
import { ANDROID_CERT_SHA256, ANDROID_PACKAGE } from "@/lib/android-cert";

/**
 * /.well-known/assetlinks.json：告诉安卓这个网站属于 Ready Check App，App 里就不显示地址栏。
 * 上架 Google Play 后，Google 会用自己的「应用签名密钥」重新签名：把 Play 管理中心
 * 「应用完整性 → 应用签名」里的 SHA-256 指纹填进 Railway 变量 ANDROID_EXTRA_SHA256（多个用逗号隔开）。
 * 指纹是公开信息，不是密钥。
 */
export function GET() {
  const extra = (process.env.ANDROID_EXTRA_SHA256 ?? "")
    .split(/[,\s]+/).map((s) => s.trim().toUpperCase()).filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
  const prints = [...new Set([...ANDROID_CERT_SHA256, ...extra])];
  const body = prints.length
    ? [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: prints } }]
    : [];
  return NextResponse.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}

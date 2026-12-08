import { NextResponse } from "next/server";
import { ANDROID_CERT_SHA256, ANDROID_PACKAGE } from "@/lib/android-cert";

/** /.well-known/assetlinks.json：告诉安卓这个网站属于 Ready Check App，App 里就不显示地址栏 */
export function GET() {
  const body = ANDROID_CERT_SHA256.length
    ? [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: ANDROID_CERT_SHA256 } }]
    : [];
  return NextResponse.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}

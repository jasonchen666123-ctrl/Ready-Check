"use client";
import { useEffect, useState } from "react";
import { copyText, toast } from "@/lib/client";
import { tt } from "@/lib/i18n";

export const SITE_URL = "https://readycheckraids.com";

/** 是不是在 iOS / 安卓 App 里打开的 */
function inApp() {
  const w = window as unknown as { Capacitor?: unknown };
  return !!w.Capacitor || document.referrer.startsWith("android-app://") || sessionStorage.getItem("rc_twa") === "1";
}

/** 「我的」页：App 里显示网页版地址，可以在浏览器打开或复制发给别人 */
export function WebLink() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (document.referrer.startsWith("android-app://")) sessionStorage.setItem("rc_twa", "1");
    setShow(inApp());
  }, []);
  if (!show) return null;
  return (
    <>
      {/* target=_blank：App 会交给系统浏览器（Safari / Chrome）打开 */}
      <a href={`${SITE_URL}/raids`} target="_blank" rel="noopener" className="spread">
        <span>{tt("在浏览器打开网页版")}</span><span className="muted">readycheckraids.com</span>
      </a>
      <button type="button" className="spread link-row" onClick={async () => { await copyText(SITE_URL); toast(tt("网址已复制")); }}>
        <span>{tt("复制网页版网址")}</span><span className="muted">{tt("复制")}</span>
      </button>
    </>
  );
}

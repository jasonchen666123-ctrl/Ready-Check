import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["pg", "web-push"],
  // Docker 部署用独立产物（.next/standalone），镜像里不需要完整 node_modules
  output: "standalone",
  env: { NEXT_PUBLIC_APP_VERSION: pkg.version },
  // 图标和团本图：浏览器缓存 1 天，过期后先用旧的、后台再更新（一周内）
  // 安卓 App 验证网站归属（App 打开时不显示浏览器地址栏）
  async rewrites() {
    return [{ source: "/.well-known/assetlinks.json", destination: "/api/assetlinks" }];
  },
  async headers() {
    const cache = [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }];
    return [
      { source: "/wi/:path*", headers: cache },
      { source: "/art/:path*", headers: cache },
      { source: "/icon.svg", headers: cache },
      // 标志和图标会被邮件、Supabase 模板预览等别的网站引用：允许跨站加载
      { source: "/:file(logo-128.png|icon-192.png|icon-512.png|icon-maskable-512.png|apple-touch-icon.png|favicon.ico|favicon-48.png)",
        headers: [...cache, { key: "Cross-Origin-Resource-Policy", value: "cross-origin" }, { key: "Access-Control-Allow-Origin", value: "*" }] },
      // 词典带版本号参数，内容一改地址就变，可以放心长缓存
      { source: "/i18n/:path*", headers: cache },
    ];
  },
};

export default nextConfig;

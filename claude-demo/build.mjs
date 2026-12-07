/**
 * 生成 Claude 演示版：node claude-demo/build.mjs → dist-claude/
 * 用 src/ 与 scripts/ 的同一份代码打包；只替换掉 Next.js 服务端、pg、Node 内置模块等浏览器里没有的部分。
 */
import { build } from "esbuild";
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync, copyFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const out = path.join(root, "dist-claude");
const gen = path.join(here, "generated");
mkdirSync(gen, { recursive: true });

const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const rel = (p) => path.relative(gen, p).replace(/\\/g, "/").replace(/\.tsx?$/, "");
const appDir = path.join(root, "src", "app");

// 接口路由
const apiFiles = walk(path.join(appDir, "api")).filter((f) => f.endsWith("route.ts"));
writeFileSync(path.join(gen, "routes.ts"), "// 构建时生成：src/app/api 下的全部路由\n" +
  apiFiles.map((f, i) => `import * as r${i} from "${rel(f)}";`).join("\n") +
  "\nexport const API_ROUTES: { pattern: string; mod: unknown }[] = [\n" +
  apiFiles.map((f, i) => `  { pattern: ${JSON.stringify("/" + path.relative(appDir, path.dirname(f)).replace(/\\/g, "/"))}, mod: r${i} },`).join("\n") + "\n];\n");

// 页面与布局
const pageFiles = walk(appDir).filter((f) => f.endsWith("page.tsx") && !f.includes(`${path.sep}api${path.sep}`));
const isAsync = (f) => /export default async function/.test(readFileSync(f, "utf8"));
const pat = (f) => "/" + path.relative(appDir, path.dirname(f)).replace(/\\/g, "/");
const layouts = walk(appDir).filter((f) => f.endsWith("layout.tsx") && path.dirname(f) !== appDir);
writeFileSync(path.join(gen, "pages.ts"), "// 构建时生成：src/app 下的全部页面\n" +
  pageFiles.map((f, i) => `import * as p${i} from "${rel(f)}";`).join("\n") + "\n" +
  layouts.map((f, i) => `import * as l${i} from "${rel(f)}";`).join("\n") + "\n" +
  `import * as rootLayout from "${rel(path.join(appDir, "layout.tsx"))}";\nimport NotFoundPage from "${rel(path.join(appDir, "not-found.tsx"))}";\n` +
  "export const PAGES: { pattern: string; mod: any; async: boolean }[] = [\n" +
  pageFiles.map((f, i) => `  { pattern: ${JSON.stringify(pat(f).replace(/\/$/, "") || "/")}, mod: p${i}, async: ${isAsync(f)} },`).join("\n") + "\n];\n" +
  "export const SEGMENT_LAYOUTS: { prefix: string; mod: any }[] = [\n" + layouts.map((f, i) => `  { prefix: ${JSON.stringify(pat(f))}, mod: l${i} },`).join("\n") + "\n];\n" +
  "export const ROOT_LAYOUT = rootLayout as any;\nexport const NOT_FOUND = NotFoundPage;\n");

// 数据库迁移（同一批 SQL 文件；pgcrypto 在浏览器版里不需要：gen_random_uuid 已内置）
const migDir = path.join(root, "db", "migrations");
const mig = Object.fromEntries(readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort()
  .map((f) => [f, readFileSync(path.join(migDir, f), "utf8").replace(/create extension if not exists pgcrypto;/gi, "-- pgcrypto: 浏览器版内置 gen_random_uuid")]));
writeFileSync(path.join(gen, "migrations.ts"), "// 构建时生成：db/migrations\nexport const MIGRATIONS: Record<string, string> = " + JSON.stringify(mig, null, 1) + ";\n");

const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const shim = (f) => path.join(here, "shims", f);
const alias = {
  "next/link": shim("next-link.tsx"), "next/navigation": shim("next-navigation.tsx"), "next/headers": shim("next-headers.ts"),
  "next/server": shim("next-server.ts"), "next": shim("empty.ts"), "server-only": shim("empty.ts"),
  "node:crypto": shim("crypto.ts"), "node:fs": shim("fs.ts"),
  "node:path": shim("path.ts"), "node:events": "events",
  "pg": shim("pg.ts"), "web-push": shim("web-push.ts"), "@supabase/ssr": shim("supabase.ts"), "@supabase/supabase-js": shim("supabase.ts"),
};

/** 浏览器沙盒里不能整页跳转：把 window.location 的跳转改为页面内路由 */
const rewrite = {
  name: "rewrite",
  setup(b) {
    b.onResolve({ filter: /^\.\/env$/ }, (a) => a.importer.includes(`${path.sep}scripts${path.sep}`) ? { path: shim("env.ts") } : undefined);
    b.onLoad({ filter: /[\\/](src|scripts)[\\/].*\.tsx?$/ }, (a) => {
      let s = readFileSync(a.path, "utf8");
      s = s.replace(/window\.location\.href\s*=\s*([^;\n]+);/g, "__rcNav.hard($1);")
        .replace(/window\.location\.reload\(\)/g, "__rcNav.reload()")
        .replace(/(window\.)?location\.origin/g, "__rcNav.origin")
        .replace(/require\.main\s*===\s*module/g, "false")
        // 静态资源改成相对路径（演示版不在网站根目录下）
        .replace(/(["'`])\/(art|wi)\//g, "$1$2/");
      return { contents: s, loader: a.path.endsWith("x") ? "tsx" : "ts" };
    });
  },
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const env = {
  AUTH_MODE: "demo", NODE_ENV: "production", DEMO_AUTH_ALLOW_PRODUCTION: "true", NEXT_RUNTIME: "browser",
  NEXT_PUBLIC_BETA_LABEL: process.env.NEXT_PUBLIC_BETA_LABEL ?? "", NEXT_PUBLIC_APP_VERSION: pkg.version,
  DATABASE_URL: "browser", NOTIFY_SCHEDULER: "off",
};
await build({
  entryPoints: [path.join(here, "main.tsx")],
  bundle: true, format: "iife", platform: "browser", target: "es2022", minify: true, sourcemap: false,
  outfile: path.join(out, "app.js"), jsx: "automatic", tsconfig: path.join(root, "tsconfig.json"),
  alias, plugins: [rewrite], logLevel: "warning",
  define: { "process.env": JSON.stringify(env), "__dirname": '"/scripts"', "import.meta.url": '"https://ready-check.example/app.js"' },
  external: ["fs/promises", "module", "url", "zlib", "stream", "util", "child_process", "worker_threads", "os", "net", "tls", "http", "https"],
});

// 页面外壳：样式表 app.css 由 src/app/layout.tsx 引入的 globals.css 打包而来
writeFileSync(path.join(out, "index.html"), `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ready Check · 魔兽无限组团助手</title>
<meta name="claude:search" content="Ready Check 魔兽世界无限组团助手的可交互演示：找团、报名、团长排名单、团聊天、私聊和消息通知。深夜蓝界面配团本场景插画，电脑与手机同一版。也叫开团工具、raid 报名表、团队名单。">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Inter:wght@400;500;600;700;900&display=swap">
<link rel="stylesheet" href="app.css">
<style>
#boot{min-height:100dvh;display:grid;place-items:center;align-content:center;gap:14px;text-align:center;color:var(--muted);padding:24px}
#boot b{font:700 20px/1 var(--font);color:var(--text)}
#boot .bar{width:180px;height:3px;border-radius:2px;background:var(--line);overflow:hidden}
#boot .bar i{display:block;width:40%;height:100%;background:var(--lava);animation:bootbar 1.2s ease-in-out infinite}
@keyframes bootbar{from{transform:translateX(-100%)}to{transform:translateX(260%)}}
</style>
</head>
<body>
<div id="boot"><b>Ready Check</b><div class="bar"><i></i></div><span id="boot-msg">正在加载…</span>
<div id="boot-retry" hidden><a class="btn btn-sm" href="#reset" onclick="location.hash='reset';location.reload();return false">清空演示数据并重试</a></div></div>
<div id="app"></div>
<script src="app.js"></script>
</body>
</html>
`);

// 静态资源：public/ 原样带上；数据库引擎
const pub = path.join(root, "public");
for (const f of walk(pub)) { if (/sw\.js$|manifest/.test(f)) continue; const d = path.join(out, path.relative(pub, f)); mkdirSync(path.dirname(d), { recursive: true }); copyFileSync(f, d); }
const pg = path.join(root, "node_modules", "@electric-sql", "pglite", "dist");
copyFileSync(path.join(pg, "pglite.wasm"), path.join(out, "pglite.wasm"));
// 数据库文件系统镜像以 base64 文本发布（托管只接受文本、脚本、图片等类型）
writeFileSync(path.join(out, "pglite-data.b64.txt"), readFileSync(path.join(pg, "pglite.data")).toString("base64"));
console.log("✓ dist-claude/ 已生成", (statSync(path.join(out, "app.js")).size / 1024 / 1024).toFixed(2), "MB app.js");

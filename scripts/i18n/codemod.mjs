// 一次性改写：把界面上的中文字符串包进 t()；模块级常量对象包进 tr()；.name_zh 改成 nm()
// 用法：node scripts/i18n/codemod.mjs [--dry]
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.argv[1], "../../..");
const DRY = process.argv.includes("--dry");
const CJK = /[一-鿿　-〿＀-￯]/;
const SKIP = new Set([
  "src/lib/i18n.ts", "src/lib/i18n-en.ts", "src/lib/notify-templates.ts", "src/lib/art-data.ts",
  "src/instrumentation.ts", "src/instrumentation-node.ts", "src/server/db.ts", "src/server/realtime.ts",
  "src/server/jobs.ts", "src/middleware.ts", "src/lib/safe-next.ts",
]);
const UI_DIRS = ["src/app/", "src/components/"]; // 只在界面代码里把 .name_zh 换成 nm()
const SQL = /\b(select|insert into|update\s+\w+\s+set|delete from|create table|alter table)\b/i;

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(d.name) && !d.name.endsWith(".d.ts") ? [p] : [];
  });
}

const keys = new Map(); // key -> [file]
const manual = [];
let changed = 0;

function isFunctionLike(n) {
  return ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n) ||
    ts.isGetAccessorDeclaration(n) || ts.isSetAccessorDeclaration(n) || ts.isConstructorDeclaration(n);
}
function inFunction(n) {
  for (let p = n.parent; p; p = p.parent) if (isFunctionLike(p)) return true;
  return false;
}
/** 模块级 const 声明的初始值（对象 / 数组），用来整体包 tr() */
function topInitializer(n) {
  let p = n;
  while (p.parent && !ts.isSourceFile(p.parent)) {
    if (ts.isVariableDeclaration(p.parent) && ts.isVariableDeclarationList(p.parent.parent) && ts.isVariableStatement(p.parent.parent.parent) && ts.isSourceFile(p.parent.parent.parent.parent)) {
      return p.parent.initializer;
    }
    p = p.parent;
  }
  return null;
}
function inCallTo(n, names) {
  for (let p = n.parent; p; p = p.parent) {
    if (ts.isCallExpression(p)) {
      const c = p.expression.getText();
      if (names.some((x) => c === x || c.startsWith(x + "."))) return true;
    }
    if (isFunctionLike(p)) return false;
  }
  return false;
}
function unwrapAs(e) {
  while (e && (ts.isAsExpression(e) || ts.isSatisfiesExpression?.(e) || ts.isParenthesizedExpression(e))) e = e.expression;
  return e;
}
function jsxCollapse(raw) {
  // JSX 文本规则：含换行时逐行去首尾空白、去掉空行、用空格连接；同一行内空格保留
  if (!raw.includes("\n")) return raw;
  const lines = raw.split(/\r?\n/);
  const out = [];
  lines.forEach((l, i) => {
    let s = l;
    if (i !== 0) s = s.replace(/^\s+/, "");
    if (i !== lines.length - 1) s = s.replace(/\s+$/, "");
    if (s) out.push(s);
  });
  return out.join(" ");
}

for (const abs of files(path.join(ROOT, "src"))) {
  const rel = path.relative(ROOT, abs).split(path.sep).join("/");
  if (SKIP.has(rel)) continue;
  const text = fs.readFileSync(abs, "utf8");
  const isTsx = abs.endsWith(".tsx");
  const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true, isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const edits = []; // {start,end,text}
  const wrapTr = new Map(); // initializer node -> true
  const used = new Set();
  const isUI = UI_DIRS.some((d) => rel.startsWith(d));
  const add = (k) => { if (!keys.has(k)) keys.set(k, new Set()); keys.get(k).add(rel); };

  const visit = (n) => {
    // .name_zh / ?.name_zh → nm(x) ；.short_zh → nms(x)
    if (isUI && ts.isPropertyAccessExpression(n) && (n.name.text === "name_zh" || n.name.text === "short_zh")) {
      const parent = n.parent;
      const isWrite = ts.isBinaryExpression(parent) && parent.left === n && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
      const isShorthand = ts.isShorthandPropertyAssignment(parent);
      if (!isWrite && !isShorthand && !inCallTo(n, ["nm", "nms"])) {
        const fn = n.name.text === "name_zh" ? "nm" : "nms";
        used.add(fn);
        edits.push({ start: n.getStart(sf), end: n.getEnd(), text: `${fn}(${n.expression.getText(sf)})`, outer: true });
        return; // 不再进子节点（避免重叠修改）
      }
    }
    if (ts.isJsxText(n) && CJK.test(n.text)) {
      const s = jsxCollapse(n.text);
      const core = s.trim();
      if (core) {
        const lead = /^\s/.test(s) && !/^\s*\n/.test(n.text) ? '{" "}' : "";
        const trail = /\s$/.test(s) && !/\n\s*$/.test(n.text) ? '{" "}' : "";
        add(core); used.add("tt");
        edits.push({ start: n.pos, end: n.end, text: `${lead}{tt(${JSON.stringify(core)})}${trail}` });
      }
      return;
    }
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && CJK.test(n.text)) {
      const p = n.parent;
      if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isExternalModuleReference(p)) return;
      if ((ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p) || ts.isEnumMember(p)) && p.name === n) return;
      if (ts.isElementAccessExpression(p) && p.argumentExpression === n) return;
      if (ts.isTaggedTemplateExpression(p)) return;
      if (SQL.test(n.text)) return;
      if (inCallTo(n, ["tt", "tr", "console", "log", "nm", "nms", "require"])) return;
      if ((ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken].includes(p.operatorToken.kind)) || ts.isCaseClause(p)) {
        manual.push(`${rel}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1} 比较中的中文：${n.text}`);
        return;
      }
      if (!inFunction(n)) {
        const init = topInitializer(n);
        const core = init && unwrapAs(init);
        if (core && (ts.isObjectLiteralExpression(core) || ts.isArrayLiteralExpression(core))) {
          wrapTr.set(init, true); add(n.text); used.add("tr");
        } else {
          manual.push(`${rel}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1} 模块级字符串：${n.text}`);
        }
        return;
      }
      add(n.text); used.add("tt");
      const call = `tt(${JSON.stringify(n.text)})`;
      edits.push({ start: n.getStart(sf), end: n.getEnd(), text: ts.isJsxAttribute(p) ? `{${call}}` : call });
      return;
    }
    if (ts.isTemplateExpression(n)) {
      const parts = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)];
      if (parts.some((x) => CJK.test(x)) && !ts.isTaggedTemplateExpression(n.parent)) {
        const raw = n.getText(sf);
        if (SQL.test(raw)) return ts.forEachChild(n, visit);
        if (inCallTo(n, ["console", "log"])) return;
        if (!inFunction(n)) {
          manual.push(`${rel}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1} 模块级模板：${raw.slice(0, 60)}`);
          return;
        }
        let key = n.head.text;
        n.templateSpans.forEach((s, i) => { key += `{${i}}` + s.literal.text; });
        const args = n.templateSpans.map((s) => s.expression.getText(sf));
        add(key); used.add("tt");
        edits.push({ start: n.getStart(sf), end: n.getEnd(), text: `tt(${JSON.stringify(key)}${args.map((a) => ", " + a).join("")})` });
        return;
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);

  for (const init of wrapTr.keys()) {
    edits.push({ start: init.getStart(sf), end: init.getStart(sf), text: "tr(" });
    edits.push({ start: init.getEnd(), end: init.getEnd(), text: ")" });
  }
  if (!edits.length) continue;
  // 包 tr 的位置可能和内部 t() 改写重叠：模块级字符串不做 t() 改写，所以不会重叠
  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let out = text;
  let lastStart = Infinity;
  for (const e of edits) {
    if (e.end > lastStart && e.start !== e.end) { manual.push(`${rel}: 重叠修改已跳过 @${e.start}`); continue; }
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
    if (e.start !== e.end) lastStart = e.start;
  }
  // 加 import：放在最后一个 import 之后；没有 import 就放在 "use client" 之后或文件开头
  const names = [...used].sort();
  const imp = `import { ${names.join(", ")} } from "@/lib/i18n";\n`;
  const sf2 = ts.createSourceFile(abs, out, ts.ScriptTarget.Latest, true, isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const imps = sf2.statements.filter(ts.isImportDeclaration);
  let at = 0;
  if (imps.length) at = imps[imps.length - 1].getEnd() + 1;
  else {
    const first = sf2.statements[0];
    if (first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression)) at = first.getEnd() + 1;
  }
  out = out.slice(0, at) + imp + out.slice(at);
  changed++;
  if (!DRY) fs.writeFileSync(abs, out);
}

const list = [...keys.keys()].sort();
fs.writeFileSync(path.join(ROOT, "scripts/i18n/keys.json"), JSON.stringify(list, null, 1));
fs.writeFileSync(path.join(ROOT, "scripts/i18n/manual.txt"), manual.join("\n"));
console.log(`files changed: ${changed}, keys: ${list.length}, manual: ${manual.length}`);

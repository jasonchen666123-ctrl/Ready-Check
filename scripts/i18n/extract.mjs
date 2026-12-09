// 收集需要翻译的中文：tt("…") 的第一个参数、tr(…) 里的字符串、模块级的中文字符串（多为表单校验提示）
// 用法：node scripts/i18n/extract.mjs            → 写 scripts/i18n/keys.json
//       node scripts/i18n/extract.mjs --missing  → 列出 EN 词典里还没有的句子（有缺就退出码 1）
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const CJK = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;
const SKIP = ["src/lib/i18n.ts", "src/lib/i18n-en.ts", "src/lib/art-data.ts", "src/server/db.ts", "src/server/jobs.ts", "src/server/realtime.ts", "src/instrumentation.ts", "src/instrumentation-node.ts", "src/middleware.ts", "src/lib/safe-next.ts"];
const SQL = /\b(select|insert into|update\s+\w+\s+set|delete from)\b/i;

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? files(p) : /\.(ts|tsx)$/.test(d.name) ? [p] : [];
  });
}
function inFunction(n) {
  for (let p = n.parent; p; p = p.parent) if (ts.isFunctionLike(p)) return true;
  return false;
}
function calleeOf(n) {
  for (let p = n.parent; p; p = p.parent) if (ts.isCallExpression(p)) return p;
  return null;
}

export function extract() {
  const keys = new Set();
  for (const abs of files(path.join(ROOT, "src"))) {
    const rel = path.relative(ROOT, abs).split(path.sep).join("/");
    if (SKIP.includes(rel)) continue;
    const sf = ts.createSourceFile(abs, fs.readFileSync(abs, "utf8"), ts.ScriptTarget.Latest, true, abs.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (n) => {
      if (ts.isCallExpression(n) && ["tt", "tj"].includes(n.expression.getText(sf)) && n.arguments[0] && (ts.isStringLiteral(n.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(n.arguments[0]))) {
        keys.add(n.arguments[0].text);
      }
      // tl(语言, "…") 和通知模板里的 T("…")
      if (ts.isCallExpression(n) && n.expression.getText(sf) === "tl" && n.arguments[1] && (ts.isStringLiteral(n.arguments[1]) || ts.isNoSubstitutionTemplateLiteral(n.arguments[1]))) {
        keys.add(n.arguments[1].text);
      }
      if (ts.isCallExpression(n) && n.expression.getText(sf) === "T" && n.arguments[0] && (ts.isStringLiteral(n.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(n.arguments[0]))) {
        keys.add(n.arguments[0].text);
      }
      if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && CJK.test(n.text) && !SQL.test(n.text)) {
        const p = n.parent;
        const isKey = (ts.isPropertyAssignment(p) && p.name === n) || ts.isImportDeclaration(p) || ts.isLiteralTypeNode(p);
        if (!isKey) {
          // tr(...) 包着的常量
          for (let q = n.parent; q; q = q.parent) {
            if (ts.isCallExpression(q) && q.expression.getText(sf) === "tr") { keys.add(n.text); break; }
            if (ts.isFunctionLike(q)) break;
          }
          // 模块级（不在函数里）的中文字符串：表单校验提示等，由接口统一翻译
          if (!inFunction(n)) {
            const c = calleeOf(n);
            if (!c || !/^console|^log/.test(c.expression.getText(sf))) keys.add(n.text);
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return [...keys].filter((k) => CJK.test(k)).sort();
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const keys = extract();
  if (process.argv.includes("--missing")) {
    const src = fs.readFileSync(path.join(ROOT, "src/lib/i18n-en.ts"), "utf8");
    const json = JSON.parse(src.slice(src.indexOf("{"), src.lastIndexOf("}") + 1));
    const miss = keys.filter((k) => !(k in json));
    console.log(miss.join("\n"));
    console.error(`missing ${miss.length} / ${keys.length}`);
    process.exit(miss.length ? 1 : 0);
  } else {
    fs.writeFileSync(path.join(ROOT, "scripts/i18n/keys.json"), JSON.stringify(keys, null, 1));
    console.log(`keys: ${keys.length}`);
  }
}

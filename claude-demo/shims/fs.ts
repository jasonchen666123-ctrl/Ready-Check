/** node:fs 的最小替身：只给迁移脚本读 db/migrations 下的 SQL（构建时打包进来） */
import { MIGRATIONS } from "../generated/migrations";
const base = (p: string) => p.split("/").pop()!;
export function readdirSync(_dir: string) { return Object.keys(MIGRATIONS); }
export function readFileSync(p: string) { const f = MIGRATIONS[base(p)]; if (f === undefined) throw new Error("找不到文件 " + p); return f; }
export function existsSync() { return false; }
export default { readdirSync, readFileSync, existsSync };

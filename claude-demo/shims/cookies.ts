/** 浏览器版的 cookie 罐：替代服务端 cookie（按浏览器保存在 localStorage） */
const KEY = "rc-demo-cookies";
let jar: Record<string, string> = {};
try { jar = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { jar = {}; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(jar)); } catch { /* 存不了就只在本页有效 */ } };
export const cookieJar = {
  get: (name: string) => (name in jar ? { name, value: jar[name] } : undefined),
  getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })),
  set: (name: string, value: string) => { jar[name] = value; save(); },
  delete: (name: string) => { delete jar[name]; save(); },
  clear: () => { jar = {}; save(); },
};

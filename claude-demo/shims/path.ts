export function join(...parts: string[]) { return parts.join("/").replace(/\/+/g, "/"); }
export function resolve(...parts: string[]) { return join(...parts); }
export function dirname(p: string) { return p.split("/").slice(0, -1).join("/"); }
export default { join, resolve, dirname };

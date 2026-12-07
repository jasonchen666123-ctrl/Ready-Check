import { cookieJar } from "./cookies";
export async function cookies() {
  return {
    get: (n: string) => cookieJar.get(n),
    getAll: () => cookieJar.getAll(),
    set: (n: string | { name: string; value: string }, v?: string) => typeof n === "string" ? cookieJar.set(n, v ?? "") : cookieJar.set(n.name, n.value),
    delete: (n: string) => cookieJar.delete(n),
    has: (n: string) => !!cookieJar.get(n),
  };
}
export async function headers() { return new Headers(); }

import { cookieJar } from "./cookies";
/** NextResponse 的浏览器替身：cookie 直接写进 cookie 罐 */
export class NextResponse extends Response {
  cookies = {
    set: (name: string, value: string) => cookieJar.set(name, value),
    delete: (name: string) => cookieJar.delete(name),
    get: (name: string) => cookieJar.get(name),
  };
  static json(data: unknown, init: ResponseInit = {}) {
    const h = new Headers(init.headers);
    h.set("Content-Type", "application/json");
    return new NextResponse(JSON.stringify(data), { ...init, headers: h });
  }
  static redirect(url: string | URL, status = 307) { return new NextResponse(null, { status, headers: { Location: String(url) } }); }
  static next() { return new NextResponse(null); }
}
export type NextRequest = Request & { nextUrl: URL };

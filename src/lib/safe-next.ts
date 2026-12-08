/** 登录后跳转只允许站内相对路径，防止开放重定向 */
export function safeNext(raw: string | null): string {
  const v = raw ?? "/raids";
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/raids";
}

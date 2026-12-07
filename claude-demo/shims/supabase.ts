/** 演示版不连 Supabase（只用演示登录） */
const err = { message: "演示版只能用演示身份登录" };
const auth = new Proxy({}, { get: () => async () => ({ data: { user: null, session: null }, error: err }) });
export const createServerClient = () => ({ auth });
export const createBrowserClient = () => ({ auth });
export const createClient = () => ({ auth });

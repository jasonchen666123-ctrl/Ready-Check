"use client";
import { createContext, useContext } from "react";

export type ClientSession = {
  id: string;
  displayName: string;
  emailVerified: boolean;
  isAdmin: boolean;
  email: string | null;
  phone?: string | null;
  mode: "supabase" | "demo";
  regionId: string | null;
} | null;

type CtxValue = { session: ClientSession; authMode: "supabase" | "demo"; regionId: string | null };
const Ctx = createContext<CtxValue>({ session: null, authMode: "demo", regionId: null });

export function SessionProvider({
  session,
  authMode,
  regionId,
  children,
}: {
  session: ClientSession;
  authMode: "supabase" | "demo";
  /** 当前大区：已登录读账号资料，游客读 cookie */
  regionId: string | null;
  children: React.ReactNode;
}) {
  return <Ctx.Provider value={{ session, authMode, regionId }}>{children}</Ctx.Provider>;
}

export const useSession = () => useContext(Ctx).session;
export const useAuthMode = () => useContext(Ctx).authMode;
/** 当前大区 id；未选择时为 null */
export const useRegionId = () => useContext(Ctx).regionId;

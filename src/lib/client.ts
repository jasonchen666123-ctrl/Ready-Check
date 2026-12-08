"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Dictionary } from "./constants";
import { tt } from "@/lib/i18n";

export class ApiError extends Error {
  constructor(message: string, public code: string, public status: number) {
    super(message);
  }
}

/** 正在进行的请求数：页面切换的进度条会等新页面的数据都回来再收起 */
let inflight = 0;
const netListeners = new Set<() => void>();
const netChanged = () => netListeners.forEach((f) => f());
export const net = {
  count: () => inflight,
  subscribe(f: () => void) { netListeners.add(f); return () => { netListeners.delete(f); }; },
};

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  inflight++; netChanged();
  try {
    return await apiInner<T>(path, opts);
  } finally {
    inflight--; netChanged();
  }
}

async function apiInner<T>(path: string, opts: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      res.status === 401 ? tt("请先登录") : res.status === 403 ? data.error ?? tt("没有权限") : data.error ?? tt("请求失败（{0}）", res.status);
    throw new ApiError(msg, data.code ?? "ERROR", res.status);
  }
  return data as T;
}

let dictPromise: Promise<Dictionary> | null = null;
export function useDictionary() {
  const [dict, setDict] = useState<Dictionary | null>(null);
  useEffect(() => {
    dictPromise ??= api<Dictionary>("/api/dictionary");
    dictPromise.then(setDict).catch(() => (dictPromise = null));
  }, []);
  return dict;
}

export function lookup(dict: Dictionary | null) {
  const by = <T extends { id: string }>(arr: T[] = []) => Object.fromEntries(arr.map((x) => [x.id, x])) as Record<string, T>;
  return {
    inst: by(dict?.instances),
    realm: by(dict?.realms),
    region: by(dict?.regions),
    ruleset: by(dict?.rulesets),
    cls: by(dict?.classes),
    spec: by(dict?.specs),
    style: by(dict?.raidStyles),
    loot: by(dict?.lootMethods),
  };
}

/** 访问者时区（服务端渲染时为 null，避免水合不一致） */
const subscribe = () => () => {};
export function useTimeZone(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => null,
  );
}

/** 简单的全局提示 */
type Toast = { text: string; bad?: boolean } | null;
let toastState: Toast = null;
const listeners = new Set<() => void>();
export function toast(text: string, bad = false) {
  toastState = { text, bad };
  listeners.forEach((l) => l());
  setTimeout(() => {
    if (toastState?.text === text) {
      toastState = null;
      listeners.forEach((l) => l());
    }
  }, 2600);
}
export function useToast() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => toastState,
    () => null,
  );
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

/** 角色当前选择（用于「同服同阵营」「缺我的职责」） */
const CHAR_KEY = "rc.activeCharacter";
export function getActiveCharacterId(): string | null {
  try {
    return localStorage.getItem(CHAR_KEY);
  } catch {
    return null;
  }
}
export function setActiveCharacterId(id: string | null) {
  try {
    if (id) localStorage.setItem(CHAR_KEY, id);
    else localStorage.removeItem(CHAR_KEY);
  } catch {
    /* 存储不可用时忽略 */
  }
}

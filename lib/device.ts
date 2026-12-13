// Per-device state for Client Components: media queries and small remembered choices.

import { useCallback, useMemo, useSyncExternalStore } from "react";

/** The Tailwind breakpoints the code reads, as media queries (Tailwind's defaults: md 48rem, lg 64rem, xl 80rem). */
export const BREAKPOINT = {
  md: "(width >= 48rem)",
  lg: "(width >= 64rem)",
  xl: "(width >= 80rem)",
} as const;

/** The primary pointer is a finger. */
export const COARSE_POINTER = "(pointer: coarse)";

function subscribeMedia(query: string, cb: () => void) {
  const mq = window.matchMedia(query);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

/** Whether `query` matches now (browser only). */
export const matchesMedia = (query: string) => window.matchMedia(query).matches;

/** Whether `query` matches, following changes; false while server rendering. */
export function useMediaQuery(query: string) {
  const subscribe = useCallback((cb: () => void) => subscribeMedia(query, cb), [query]);
  return useSyncExternalStore(
    subscribe,
    () => matchesMedia(query),
    () => false,
  );
}

/** A remembered yes/no on this device. */
export type StoredBoolean = {
  /** The choice, or null when none was made. */
  read(): boolean | null;
  write(next: boolean): void;
  subscribe(cb: () => void): () => void;
};

// What was written in this tab wins over localStorage, so a choice holds even when storage
// refuses writes (private modes, full quota) or can't be read at all.
const memory = new Map<string, boolean>();
const listeners = new Map<string, Set<() => void>>();

/** A choice kept in localStorage under `key` when it works, in memory when it doesn't. */
export function storedBoolean(key: string): StoredBoolean {
  const subs = listeners.get(key) ?? new Set();
  listeners.set(key, subs);
  return {
    read() {
      const remembered = memory.get(key);
      if (remembered !== undefined) return remembered;
      try {
        const v = localStorage.getItem(key);
        return v === null ? null : v === "1";
      } catch {
        return null;
      }
    },
    write(next) {
      memory.set(key, next);
      try {
        localStorage.setItem(key, next ? "1" : "0");
      } catch {}
      subs.forEach((l) => l());
    },
    subscribe(cb) {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
  };
}

/**
 * The stored choice, else `fallback` (a value, or a media query that decides while unset).
 * Null while server rendering and hydrating, when the device isn't known yet.
 */
export function useStoredBoolean(store: StoredBoolean, fallback: boolean | string) {
  const subscribe = useCallback(
    (cb: () => void) => {
      const unsubscribe = store.subscribe(cb);
      const unwatch = typeof fallback === "string" ? subscribeMedia(fallback, cb) : () => {};
      return () => {
        unsubscribe();
        unwatch();
      };
    },
    [store, fallback],
  );
  return useSyncExternalStore<boolean | null>(
    subscribe,
    () => store.read() ?? (typeof fallback === "string" ? matchesMedia(fallback) : fallback),
    () => null,
  );
}

/** A remembered list of strings on this device. */
export type StoredStrings = {
  /** The remembered list as JSON text (a stable value for `useSyncExternalStore`). */
  read(): string;
  write(next: readonly string[]): void;
  subscribe(cb: () => void): () => void;
};

const NONE = "[]";
const unsynced = new Map<string, string>();

/** A list kept in localStorage under `key` when it works, in memory when storage refuses writes. */
export function storedStrings(key: string): StoredStrings {
  const subs = listeners.get(key) ?? new Set();
  listeners.set(key, subs);
  return {
    read() {
      try {
        return localStorage.getItem(key) ?? NONE;
      } catch {
        return unsynced.get(key) ?? NONE;
      }
    },
    write(next) {
      const json = JSON.stringify(next);
      try {
        localStorage.setItem(key, json);
      } catch {
        unsynced.set(key, json);
      }
      subs.forEach((l) => l());
    },
    subscribe(cb) {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
  };
}

/** The remembered strings (none while server rendering), following changes. */
export function useStoredStrings(store: StoredStrings): readonly string[] {
  const raw = useSyncExternalStore(store.subscribe, store.read, () => NONE);
  return useMemo(() => {
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
    } catch {
      return [];
    }
  }, [raw]);
}

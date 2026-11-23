import { afterEach, describe, expect, it, vi } from "vitest";
import { storedBoolean } from "@/lib/device";

/** A localStorage stand-in; `failing` makes that method throw, as private modes and full quotas do. */
function fakeStorage(failing: { get?: boolean; set?: boolean } = {}) {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => {
      if (failing.get) throw new Error("denied");
      return items.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (failing.set) throw new Error("denied");
      items.set(k, v);
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("storedBoolean", () => {
  it("is unset until written, then remembers the choice across stores for the same key", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    const a = storedBoolean("test.a");
    expect(a.read()).toBeNull();
    a.write(true);
    expect(storedBoolean("test.a").read()).toBe(true);
  });

  it("still toggles when reading works but writing throws", () => {
    vi.stubGlobal("localStorage", fakeStorage({ set: true }));
    const store = storedBoolean("test.b");
    store.write(true);
    expect(store.read()).toBe(true);
    store.write(false);
    expect(store.read()).toBe(false);
  });

  it("still toggles when storage is unavailable altogether", () => {
    vi.stubGlobal("localStorage", fakeStorage({ get: true, set: true }));
    const store = storedBoolean("test.c");
    expect(store.read()).toBeNull();
    store.write(true);
    expect(store.read()).toBe(true);
  });

  it("tells subscribers about a write, until they unsubscribe", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    const store = storedBoolean("test.d");
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.write(true);
    unsubscribe();
    store.write(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

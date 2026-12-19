import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { APP_NAME } from "@/lib/app-name";

const SW_SOURCE = fs.readFileSync(path.join(process.cwd(), "public/sw.js"), "utf8");

type Listener = (event: unknown) => void;

type NavigatorMock = {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

function loadServiceWorker(windowClients: unknown[], navigatorOverride?: NavigatorMock) {
  const listeners = new Map<string, Listener>();
  const openWindow = vi.fn(async () => ({ focused: true }));
  const showNotification = vi.fn(async () => {});
  const setAppBadge = vi.fn(async () => {});
  const clearAppBadge = vi.fn(async () => {});
  const nav: NavigatorMock = navigatorOverride ?? { setAppBadge, clearAppBadge };

  const selfMock = {
    location: { origin: "https://unitakip.example" },
    navigator: nav,
    addEventListener(type: string, fn: Listener) {
      listeners.set(type, fn);
    },
    registration: { showNotification },
    clients: {
      matchAll: vi.fn(async () => windowClients),
      openWindow,
    },
  };

  vm.runInNewContext(SW_SOURCE, { self: selfMock, navigator: nav, URL });
  return { listeners, openWindow, showNotification, setAppBadge, clearAppBadge };
}

async function dispatchPush(listeners: Map<string, Listener>, payload: Record<string, unknown>) {
  let pending: Promise<unknown> | undefined;
  const handler = listeners.get("push");
  expect(handler).toBeDefined();
  handler!({
    data: {
      json: () => payload,
      text: () => JSON.stringify(payload),
    },
    waitUntil(promise: Promise<unknown>) {
      pending = promise;
    },
  });
  await pending;
}

async function dispatchNotificationClick(
  listeners: Map<string, Listener>,
  link = "/submissions/k9x2m8",
) {
  let pending: Promise<unknown> | undefined;
  const close = vi.fn();
  const handler = listeners.get("notificationclick");
  expect(handler).toBeDefined();
  handler!({
    notification: { close, data: { link } },
    waitUntil(promise: Promise<unknown>) {
      pending = promise;
    },
  });
  expect(close).toHaveBeenCalledTimes(1);
  await pending;
}

describe("public/sw.js notificationclick", () => {
  it("focuses the WindowClient returned by client.navigate() on success", async () => {
    const navigatedFocus = vi.fn(async () => {});
    const originalFocus = vi.fn(async () => {});
    const client = {
      url: "https://unitakip.example/home",
      navigate: vi.fn(async () => ({ focus: navigatedFocus })),
      focus: originalFocus,
    };

    const { listeners, openWindow } = loadServiceWorker([client]);
    await dispatchNotificationClick(listeners, "/submissions/k9x2m8");

    expect(client.navigate).toHaveBeenCalledWith("https://unitakip.example/submissions/k9x2m8");
    expect(navigatedFocus).toHaveBeenCalledTimes(1);
    expect(originalFocus).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it("falls back to clients.openWindow() when client.navigate() rejects", async () => {
    const client = {
      url: "https://unitakip.example/home",
      navigate: vi.fn(async () => {
        throw new TypeError("Cannot navigate");
      }),
      focus: vi.fn(async () => {}),
    };

    const { listeners, openWindow } = loadServiceWorker([client]);
    await dispatchNotificationClick(listeners, "/submissions/k9x2m8");

    expect(client.navigate).toHaveBeenCalledWith("https://unitakip.example/submissions/k9x2m8");
    expect(client.focus).not.toHaveBeenCalled();
    expect(openWindow).toHaveBeenCalledWith("https://unitakip.example/submissions/k9x2m8");
  });

  it("falls back to clients.openWindow() when client.navigate() resolves to null", async () => {
    const client = {
      url: "https://unitakip.example/home",
      navigate: vi.fn(async () => null),
      focus: vi.fn(async () => {}),
    };

    const { listeners, openWindow } = loadServiceWorker([client]);
    await dispatchNotificationClick(listeners, "/inbox");

    expect(client.focus).not.toHaveBeenCalled();
    expect(openWindow).toHaveBeenCalledWith("https://unitakip.example/inbox");
  });
});

describe("public/sw.js push", () => {
  it("shows the notification and sets the OS app badge when payload includes a positive unreadCount", async () => {
    const { listeners, showNotification, setAppBadge, clearAppBadge } = loadServiceWorker([]);

    await dispatchPush(listeners, {
      title: "New announcement",
      body: "An announcement was posted.",
      link: "/inbox",
      unreadCount: 4,
    });

    expect(showNotification).toHaveBeenCalledWith(
      "New announcement",
      expect.objectContaining({ body: "An announcement was posted.", data: { link: "/inbox" } }),
    );
    expect(setAppBadge).toHaveBeenCalledWith(4);
    expect(clearAppBadge).not.toHaveBeenCalled();
  });

  it("clears the OS app badge when unreadCount is 0 and ignores omitted or invalid values", async () => {
    const { listeners, setAppBadge, clearAppBadge } = loadServiceWorker([]);

    await dispatchPush(listeners, { title: "Handled", body: "", link: "/inbox", unreadCount: 0 });
    expect(clearAppBadge).toHaveBeenCalledTimes(1);
    expect(setAppBadge).not.toHaveBeenCalled();

    await dispatchPush(listeners, { title: "Legacy", body: "", link: "/inbox" });
    await dispatchPush(listeners, { title: "Bad", body: "", link: "/inbox", unreadCount: -1 });
    await dispatchPush(listeners, { title: "Float", body: "", link: "/inbox", unreadCount: 1.5 });
    await dispatchPush(listeners, { title: "Str", body: "", link: "/inbox", unreadCount: "3" });
    expect(clearAppBadge).toHaveBeenCalledTimes(1);
    expect(setAppBadge).not.toHaveBeenCalled();
  });

  it("still displays the notification when the Badging API is absent or rejects", async () => {
    const unsupported = loadServiceWorker([], {});
    await expect(
      dispatchPush(unsupported.listeners, { title: "Hi", body: "Body", link: "/inbox", unreadCount: 2 }),
    ).resolves.toBeUndefined();
    expect(unsupported.showNotification).toHaveBeenCalledTimes(1);

    const rejecting = loadServiceWorker([], {
      setAppBadge: vi.fn(async () => {
        throw new Error("Badge failed");
      }),
      clearAppBadge: vi.fn(async () => {
        throw new Error("Clear failed");
      }),
    });
    await expect(
      dispatchPush(rejecting.listeners, { title: "Hi", body: "Body", link: "/inbox", unreadCount: 2 }),
    ).resolves.toBeUndefined();
    await expect(
      dispatchPush(rejecting.listeners, { title: "Zero", body: "", link: "/inbox", unreadCount: 0 }),
    ).resolves.toBeUndefined();
    expect(rejecting.showNotification).toHaveBeenCalledTimes(2);
  });

  it("titles a notification without a title with the app's name", async () => {
    const { listeners, showNotification } = loadServiceWorker([]);
    await dispatchPush(listeners, { title: " ", body: "Body", link: "/inbox" });
    expect(showNotification).toHaveBeenCalledWith(APP_NAME, expect.anything());
  });
});

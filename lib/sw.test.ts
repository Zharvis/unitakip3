import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

const SW_SOURCE = fs.readFileSync(path.join(process.cwd(), "public/sw.js"), "utf8");

type Listener = (event: unknown) => void;

function loadServiceWorker(windowClients: unknown[]) {
  const listeners = new Map<string, Listener>();
  const openWindow = vi.fn(async () => ({ focused: true }));
  const showNotification = vi.fn(async () => {});

  const selfMock = {
    location: { origin: "https://unitakip.example" },
    addEventListener(type: string, fn: Listener) {
      listeners.set(type, fn);
    },
    registration: { showNotification },
    clients: {
      matchAll: vi.fn(async () => windowClients),
      openWindow,
    },
  };

  vm.runInNewContext(SW_SOURCE, { self: selfMock, URL });
  return { listeners, openWindow, showNotification };
}

async function dispatchNotificationClick(
  listeners: Map<string, Listener>,
  link = "/submissions/42",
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
    await dispatchNotificationClick(listeners, "/submissions/42");

    expect(client.navigate).toHaveBeenCalledWith("https://unitakip.example/submissions/42");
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
    await dispatchNotificationClick(listeners, "/submissions/42");

    expect(client.navigate).toHaveBeenCalledWith("https://unitakip.example/submissions/42");
    expect(client.focus).not.toHaveBeenCalled();
    expect(openWindow).toHaveBeenCalledWith("https://unitakip.example/submissions/42");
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

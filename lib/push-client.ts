"use client";

import { useSyncExternalStore } from "react";

/**
 * Browser-side Web Push subscription helpers for the current device (ADR 0005).
 * Permission is requested ONLY when the User explicitly taps an enable button (`subscribeCurrentDevice`).
 */

export type SerializedPushSubscription = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function getNotificationPermission(): NotificationPermission | "unsupported" {
  if (!isPushSupported()) return "unsupported";
  return Notification.permission;
}

const permissionListeners = new Set<() => void>();

/** Listens for permission changes: ours (`subscribeCurrentDevice`) and, where the browser reports them, the user's. */
function subscribePermission(listener: () => void) {
  permissionListeners.add(listener);
  let status: PermissionStatus | null = null;
  let gone = false;
  navigator.permissions
    ?.query({ name: "notifications" })
    .then((s) => {
      if (gone) return;
      status = s;
      s.addEventListener("change", listener);
    })
    .catch(() => {});
  return () => {
    gone = true;
    permissionListeners.delete(listener);
    status?.removeEventListener("change", listener);
  };
}

/** This browser's notification permission, kept current. `unsupported` on the server. */
export function useNotificationPermission(): NotificationPermission | "unsupported" {
  return useSyncExternalStore(subscribePermission, getNotificationPermission, () => "unsupported");
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export function serializePushSubscription(sub: PushSubscription): SerializedPushSubscription | null {
  const json = sub.toJSON();
  const endpoint = json.endpoint ?? sub.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!endpoint || !p256dh || !auth) return null;
  return { endpoint, p256dh, auth };
}

/** Returns this browser's existing push subscription (if any) without requesting permission. */
export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration) return null;
  return registration.pushManager.getSubscription();
}

export type SubscribeResult =
  | { status: "subscribed"; subscription: SerializedPushSubscription }
  | { status: "denied" }
  | { status: "dismissed" }
  | { status: "unsupported" };

/**
 * Requests browser notification permission (must be called directly from a user gesture),
 * registers `/sw.js`, and creates (or reuses) this device's PushSubscription.
 */
export async function subscribeCurrentDevice(vapidPublicKey: string): Promise<SubscribeResult> {
  if (!isPushSupported()) return { status: "unsupported" };

  let permission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
    permissionListeners.forEach((l) => l());
  }
  if (permission === "denied") return { status: "denied" };
  if (permission !== "granted") return { status: "dismissed" };

  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }

  const serialized = serializePushSubscription(subscription);
  if (!serialized) {
    throw new Error("Browser returned an incomplete push subscription.");
  }

  return { status: "subscribed", subscription: serialized };
}

/**
 * Unsubscribes this browser's active push subscription (if any) and returns its endpoint so the
 * server can delete the matching row. Leaves other devices untouched.
 */
export async function unsubscribeCurrentDevice(): Promise<string | null> {
  const subscription = await getCurrentPushSubscription();
  if (!subscription) return null;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  return endpoint;
}

/** Narrow Badging API surface (`navigator` in browsers supporting the W3C Badging API). */
export type AppBadgeTarget = {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

/**
 * Syncs the OS / Home Screen app icon badge to `count` via the Badging API.
 */
export async function syncAppBadge(
  count: number,
  target: AppBadgeTarget | null = typeof navigator !== "undefined" ? navigator : null,
): Promise<void> {
  if (!target || !Number.isFinite(count)) return;
  try {
    if (count > 0) {
      if (typeof target.setAppBadge === "function") await target.setAppBadge(Math.floor(count));
    } else if (typeof target.clearAppBadge === "function") {
      await target.clearAppBadge();
    }
  } catch {
    // Ignore Badging API errors (e.g. non-installed tab or revoked permission).
  }
}

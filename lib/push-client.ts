"use client";

/**
 * Browser-side Web Push subscription helpers for the current device (ADR 0005).
 * Permission is requested ONLY when the User explicitly taps the enable toggle (`subscribeCurrentDevice`).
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

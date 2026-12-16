// Web Push delivery engine for Core Notifications (ADR 0005).
// Sends personal-data-free push payloads rendered in each device subscription's stored locale,
// respecting per-kind push preferences and cleaning up expired (404/410) subscriptions.
import "server-only";
import { after } from "next/server";
import { sendNotification as sendWebPush } from "web-push";
import type { Tables } from "@/lib/database.types";
import { loadI18nForLocale } from "@/lib/i18n/load";
import type { NotificationKindMeta } from "@/lib/module-manifest";
import { effectivePushEnabled, formatPushCopy, notificationKindKey } from "@/lib/notifications";
import type { Supabase } from "@/lib/supabase";
import { createAdminClient } from "@/utils/supabase/admin";

/** Minimal push metadata needed from a Notification kind's manifest entry. */
export type PushKindMeta = Pick<NotificationKindMeta, "pushEnabled" | "pushTitle" | "pushBody">;

/** Personal-data-free JSON payload delivered to `/sw.js`. */
export type PushPayload = {
  title: string;
  body: string;
  link: string;
  unreadCount?: number;
};

/** Stored browser push subscription fields needed to deliver one Web Push message. */
export type PushSubscriptionTarget = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

/** Normalized outcome of a single outbound Web Push attempt. */
export type PushSendOutcome = "ok" | "gone" | "error";

/** Narrow boundary interface around outbound Web Push HTTP delivery (default: `web-push`). */
export type PushTransport = {
  sendPush(subscription: PushSubscriptionTarget, payload: PushPayload): Promise<PushSendOutcome>;
};

/** Runtime server-only VAPID credentials required for outbound Web Push. */
export type VapidConfig = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

/**
 * Turns a stored Notification's `(module, kind)` into its push metadata: the Module registry's
 * Notification catalog for the cron, or a sender's bound source for immediate sends.
 */
export type PushKindLookup = {
  get(module: string, kind: string): PushKindMeta | undefined;
};

/** Schedules an asynchronous post-response task (defaults to Next.js `after()`). */
export type PushScheduler = (task: () => Promise<void>) => void;

export type DeliverPushOptions = {
  /** Injectable service-role client (for tests); defaults to runtime `SUPABASE_SECRET_KEY`. */
  supabase?: Supabase;
  /** Injectable push transport (for tests); defaults to `web-push` when VAPID is configured. */
  transport?: PushTransport;
};

const WEB_PUSH_TIMEOUT_MS = 10_000;

/**
 * Reads `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` from runtime environment
 * variables. Returns null when any value is missing or blank so push delivery is a clean no-op.
 */
export function getVapidConfig(): VapidConfig | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

/** Default production `PushTransport` backed by the `web-push` package. */
export function createWebPushTransport(vapid: VapidConfig): PushTransport {
  return {
    async sendPush(subscription, payload) {
      try {
        await sendWebPush(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          JSON.stringify(payload),
          {
            vapidDetails: {
              subject: vapid.subject,
              publicKey: vapid.publicKey,
              privateKey: vapid.privateKey,
            },
            timeout: WEB_PUSH_TIMEOUT_MS,
          },
        );
        return "ok";
      } catch (error) {
        const statusCode =
          error && typeof error === "object" && "statusCode" in error
            ? Number((error as { statusCode?: unknown }).statusCode)
            : undefined;
        if (statusCode === 404 || statusCode === 410) {
          return "gone";
        }
        console.error("[push] Web Push delivery failed:", error);
        return "error";
      }
    },
  };
}

/**
 * Schedules `task` asynchronously via Next.js `after()` so calling Server Actions finish without
 * waiting on external push services. Falls back to running inline outside a Next.js request scope
 * (such as Vitest integration tests or standalone scripts).
 */
export async function schedulePushTask(
  task: () => Promise<void>,
  scheduler: PushScheduler = after,
): Promise<void> {
  const safeTask = async () => {
    try {
      await task();
    } catch (error) {
      console.error("[push] Unexpected error during push delivery:", error);
    }
  };

  try {
    scheduler(safeTask);
  } catch {
    await safeTask();
  }
}

// ── Outbound delivery engine ─────────────────────────────────

type NotificationDeliveryRow = Pick<Tables<"notifications">, "facility_id" | "user_id" | "module" | "kind" | "link">;

/**
 * Delivers Web Push notifications for a batch of newly created `notifications` rows.
 * - No-ops cleanly when no transport is injected and VAPID env vars are unconfigured (the one place
 *   that decides whether push runs).
 * - Skips (with a warning) rows whose kind `kinds` doesn't know; their inbox rows stay.
 * - Skips recipients whose effective push preference for `(module, kind)` is disabled.
 * - Renders each push payload in the target device subscription's stored `locale` using only the
 *   kind's personal-data-free push title/body and relative `link` (never `params`).
 * - Immediately deletes expired (`"gone"`, HTTP 404/410) `push_subscriptions` rows.
 * - Logs transient errors without throwing or aborting delivery to other devices or recipients.
 */
export async function deliverPushForNotifications(
  rows: readonly NotificationDeliveryRow[],
  kinds: PushKindLookup,
  options?: DeliverPushOptions,
): Promise<void> {
  if (rows.length === 0) return;

  const transport = options?.transport ?? (() => {
    const vapid = getVapidConfig();
    return vapid ? createWebPushTransport(vapid) : null;
  })();
  if (!transport) return;

  const eligible: Array<{ row: NotificationDeliveryRow; kindMeta: PushKindMeta }> = [];
  for (const row of rows) {
    const kindMeta = kinds.get(row.module, row.kind);
    if (kindMeta) eligible.push({ row, kindMeta });
    else console.warn(`[notifications] unknown kind "${row.module}:${row.kind}": inbox row kept, push skipped`);
  }
  if (eligible.length === 0) return;

  const db = options?.supabase ?? createAdminClient();
  const userIds = [...new Set(eligible.map((item) => item.row.user_id))];

  const [prefsRes, subsRes] = await Promise.all([
    db
      .from("notification_preferences")
      .select("user_id, module, kind, push_enabled")
      .in("user_id", userIds),
    db
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth, locale")
      .in("user_id", userIds),
  ]);

  if (prefsRes.error) {
    console.error("[push] Failed to load notification preferences:", prefsRes.error);
    return;
  }
  if (subsRes.error) {
    console.error("[push] Failed to load push subscriptions:", subsRes.error);
    return;
  }

  const subscriptions = subsRes.data;
  if (subscriptions.length === 0) return;

  const prefsByUser = new Map<string, Map<string, boolean>>();
  for (const pref of prefsRes.data) {
    let userPrefs = prefsByUser.get(pref.user_id);
    if (!userPrefs) {
      userPrefs = new Map<string, boolean>();
      prefsByUser.set(pref.user_id, userPrefs);
    }
    userPrefs.set(notificationKindKey(pref.module, pref.kind), pref.push_enabled);
  }

  const subsByUser = new Map<string, typeof subscriptions>();
  for (const sub of subscriptions) {
    const list = subsByUser.get(sub.user_id);
    if (list) list.push(sub);
    else subsByUser.set(sub.user_id, [sub]);
  }

  const targets: Array<{ row: NotificationDeliveryRow; kindMeta: PushKindMeta; userSubs: typeof subscriptions }> = [];
  const recipientFacilityKeys = new Map<string, { userId: string; facilityId: number }>();

  for (const { row, kindMeta } of eligible) {
    const userPrefs = prefsByUser.get(row.user_id) ?? new Map<string, boolean>();
    const enabled = effectivePushEnabled(
      { module: row.module, id: row.kind, pushEnabled: kindMeta.pushEnabled },
      userPrefs,
    );
    if (!enabled) continue;

    const userSubs = subsByUser.get(row.user_id);
    if (!userSubs || userSubs.length === 0) continue;

    targets.push({ row, kindMeta, userSubs });
    recipientFacilityKeys.set(`${row.user_id}:${row.facility_id}`, {
      userId: row.user_id,
      facilityId: row.facility_id,
    });
  }
  if (targets.length === 0) return;

  const unreadByUserFacility = new Map<string, number>();
  await Promise.all(
    [...recipientFacilityKeys.entries()].map(async ([key, { userId, facilityId }]) => {
      const { count, error } = await db
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("facility_id", facilityId)
        .is("read_at", null)
        .is("settled_at", null);
      if (error) {
        console.error("[push] Failed to count unread notifications for badge:", error);
        return;
      }
      if (typeof count === "number") unreadByUserFacility.set(key, count);
    }),
  );

  const deletedSubIds = new Set<number>();
  const deliveries: Promise<void>[] = [];

  for (const { row, kindMeta, userSubs } of targets) {
    const unreadCount = unreadByUserFacility.get(`${row.user_id}:${row.facility_id}`);
    for (const sub of userSubs) {
      deliveries.push(
        (async () => {
          const i18n = await loadI18nForLocale(sub.locale);
          const payload: PushPayload = {
            ...formatPushCopy(kindMeta, i18n),
            link: row.link,
            ...(unreadCount !== undefined ? { unreadCount } : {}),
          };

          let outcome: PushSendOutcome;
          try {
            outcome = await transport.sendPush(
              { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
              payload,
            );
          } catch (error) {
            console.error("[push] Push transport threw unexpectedly:", error);
            return;
          }

          if (outcome === "gone") {
            if (!deletedSubIds.has(sub.id)) {
              deletedSubIds.add(sub.id);
              const { error } = await db.from("push_subscriptions").delete().eq("id", sub.id);
              if (error) {
                console.error("[push] Failed to delete expired push subscription:", error);
              }
            }
          } else if (outcome === "error") {
            console.error(`[push] Transient push error for subscription ${sub.id}`);
          }
        })(),
      );
    }
  }

  await Promise.allSettled(deliveries);
}

/** When `deliverNotificationPush` runs: after the response (immediate sends) or inline (cron). */
export type PushTiming = "after-response" | "inline";

export type DeliverNotificationPushOptions = DeliverPushOptions & {
  timing: PushTiming;
  /** Post-response scheduler for `timing: "after-response"` (defaults to Next.js `after()`). */
  schedule?: PushScheduler;
};

/**
 * The one delivery step once Notification rows exist: delivers their Web Push, resolving each
 * kind's push metadata through `kinds`, either after the response or inline.
 */
export async function deliverNotificationPush(
  rows: readonly NotificationDeliveryRow[],
  kinds: PushKindLookup,
  { timing, schedule, ...options }: DeliverNotificationPushOptions,
): Promise<void> {
  if (rows.length === 0) return;
  const deliver = () => deliverPushForNotifications(rows, kinds, options);
  if (timing === "inline") await deliver();
  else await schedulePushTask(deliver, schedule);
}

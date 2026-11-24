// Core Notifications server API and inbox data layer (ADR 0005).
// Modules call `sendNotification`, `scheduleNotification`, `cancelScheduledNotification`, and
// `settleNotifications`; inbox pages and Server Actions call the RLS-scoped inbox queries and
// mutations with the viewer's authenticated Supabase client.
import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { check } from "@/lib/action";
import { resolveActiveViewer } from "@/lib/auth";
import type { Json, Tables } from "@/lib/database.types";
import {
  deliverPushForNotifications,
  getVapidConfig,
  schedulePushTask,
  type PushKindMeta,
  type PushScheduler,
  type PushTransport,
} from "@/lib/push-delivery";
import type { Supabase } from "@/lib/supabase";
import { createAdminClient } from "@/utils/supabase/admin";

export {
  createWebPushTransport,
  deliverPushForNotifications,
  getVapidConfig,
  type DeliverPushOptions,
  type PushKindMeta,
  type PushPayload,
  type PushScheduler,
  type PushSendOutcome,
  type PushSubscriptionTarget,
  type PushTransport,
  type VapidConfig,
} from "@/lib/push-delivery";

export const INBOX_PAGE_SIZE = 25;

export type NotificationRow = Tables<"notifications">;
export type ScheduledNotificationRow = Tables<"scheduled_notifications">;
export type PushSubscriptionRow = Tables<"push_subscriptions">;
export type NotificationPreferenceRow = Tables<"notification_preferences">;

export type PushSubscriptionInput = {
  endpoint: string;
  p256dh: string;
  auth: string;
  locale: string;
};

export type InboxFilter = "all" | "unread";

export type NotificationAudience =
  | { type: "user"; userId: string }
  | { type: "all_staff" }
  | { type: "student"; studentId: number }
  | { type: "group"; groupId: number };

export type SendNotificationInput = {
  module: string;
  kind: string;
  /** Kind's manifest push metadata (default pushEnabled and personal-data-free push message keys). */
  kindMeta?: PushKindMeta;
  audience: NotificationAudience;
  excludeUserId?: string;
  params?: Record<string, Json | undefined>;
  link: string;
  settleKey?: string;
};

type AdminOptions = {
  /** Injectable service-role client (for tests); defaults to runtime `SUPABASE_SECRET_KEY`. */
  supabase?: Supabase;
};

export type SendNotificationOptions = AdminOptions & {
  /** Injectable Web Push transport seam (for tests); defaults to `web-push` when VAPID is configured. */
  transport?: PushTransport;
  /** Optional async task scheduler (for tests); defaults to Next.js `after()`. */
  schedule?: PushScheduler;
};

function adminClient(options?: AdminOptions): Supabase {
  return options?.supabase ?? createAdminClient();
}

/**
 * Resolves `input.audience` at delivery time, inserts one Notification row per active recipient
 * (skipping pending Users, unlinked student-role Users, and inactive Students), schedules
 * asynchronous Web Push delivery via Next.js `after()` when `input.kindMeta` is provided, and
 * returns the created rows.
 */
export async function sendNotification(
  input: SendNotificationInput,
  options?: SendNotificationOptions,
): Promise<NotificationRow[]> {
  const db = adminClient(options);
  const { audience } = input;
  const { data } = check(
    await db.rpc("send_notifications", {
      p_module: input.module,
      p_kind: input.kind,
      p_audience: audience.type,
      p_audience_user_id: audience.type === "user" ? audience.userId : undefined,
      p_audience_entity_id:
        audience.type === "student"
          ? audience.studentId
          : audience.type === "group"
            ? audience.groupId
            : undefined,
      p_exclude_user_id: input.excludeUserId,
      p_params: (input.params ?? {}) as Json,
      p_link: input.link,
      p_settle_key: input.settleKey,
    }),
  );

  const kindMeta = input.kindMeta;
  if (data.length > 0 && kindMeta && (options?.transport || getVapidConfig())) {
    await schedulePushTask(
      () =>
        deliverPushForNotifications(data, () => kindMeta, {
          supabase: db,
          transport: options?.transport,
        }),
      options?.schedule,
    );
  }

  return data;
}

export type ScheduleNotificationInput = {
  module: string;
  kind: string;
  audience: NotificationAudience;
  /** Future delivery instant (`Date` or ISO-8601 `timestamptz`, computed via facility time). */
  sendAt: Date | string;
  excludeUserId?: string;
  params?: Record<string, Json | undefined>;
  link: string;
  settleKey?: string;
  cancelKey?: string;
};

export type CancelScheduledNotificationTarget =
  | { id: number }
  | { module: string; cancelKey: string };

export type CronDeliveryOptions = AdminOptions & {
  /** Injectable Web Push transport seam (for tests); defaults to `web-push` when VAPID is configured. */
  transport?: PushTransport;
  /** Injectable cron secret (for tests); defaults to runtime `process.env.CRON_SECRET`. */
  cronSecret?: string;
  /** Max due schedules to claim per invocation (defaults to DB function default of 100). */
  limit?: number;
};

/**
 * Schedules a Notification for future delivery without inserting any inbox rows early.
 * The audience is resolved at delivery time when `sendAt` arrives.
 */
export async function scheduleNotification(
  input: ScheduleNotificationInput,
  options?: AdminOptions,
): Promise<ScheduledNotificationRow> {
  const db = adminClient(options);
  const { audience } = input;
  const sendAt = input.sendAt instanceof Date ? input.sendAt.toISOString() : input.sendAt;
  const { data } = check(
    await db.rpc("schedule_notification", {
      p_module: input.module,
      p_kind: input.kind,
      p_audience: audience.type,
      p_send_at: sendAt,
      p_audience_user_id: audience.type === "user" ? audience.userId : undefined,
      p_audience_entity_id:
        audience.type === "student"
          ? audience.studentId
          : audience.type === "group"
            ? audience.groupId
            : undefined,
      p_exclude_user_id: input.excludeUserId,
      p_params: (input.params ?? {}) as Json,
      p_link: input.link,
      p_settle_key: input.settleKey,
      p_cancel_key: input.cancelKey,
    }),
  );
  return data;
}

/**
 * Cancels pending scheduled Notifications by `id` or by `(module, cancelKey)` before `send_at`.
 * Safe no-op once already delivering, delivered, or cancelled. Returns the number of rows cancelled.
 */
export async function cancelScheduledNotification(
  target: CancelScheduledNotificationTarget,
  options?: AdminOptions,
): Promise<number> {
  const db = adminClient(options);
  const { data } = check(
    await db.rpc(
      "cancel_scheduled_notification",
      "id" in target
        ? { p_id: target.id }
        : { p_module: target.module, p_cancel_key: target.cancelKey },
    ),
  );
  return data;
}

/**
 * Validates an HTTP `Authorization: Bearer <token>` header against `expectedSecret` (defaulting to
 * runtime `CRON_SECRET`) using constant-time digest comparison. Returns `false` when `CRON_SECRET`
 * is unset/blank or the header is missing/malformed.
 */
export function verifyCronSecret(
  authorizationHeader: string | null,
  expectedSecret: string | undefined = process.env.CRON_SECRET,
): boolean {
  const expected = expectedSecret?.trim();
  if (!expected || !authorizationHeader) return false;

  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  if (!match) return false;

  const provided = match[1];
  const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();
  return timingSafeEqual(digest(provided), digest(expected));
}

/**
 * Atomically claims due `scheduled_notifications` (`send_at <= now()`), creates the resolved
 * `notifications` inbox rows, and dispatches Web Push for each created recipient row.
 */
export async function deliverDueScheduledNotifications(
  resolveKind: (module: string, kind: string) => PushKindMeta | undefined,
  options?: Omit<CronDeliveryOptions, "cronSecret">,
): Promise<{ delivered: number }> {
  const db = adminClient(options);
  const { data: rows } = check(
    await db.rpc(
      "claim_due_scheduled_notifications",
      options?.limit !== undefined ? { p_limit: options.limit } : {},
    ),
  );

  if (rows.length > 0 && (options?.transport || getVapidConfig())) {
    await deliverPushForNotifications(rows, resolveKind, {
      supabase: db,
      transport: options?.transport,
    });
  }

  return { delivered: rows.length };
}

/**
 * Handles `POST /api/cron/notifications`: validates the bearer token against runtime `CRON_SECRET`
 * (returning 401 when missing, invalid, or unset), claims due schedules atomically, and dispatches
 * Web Push for newly created recipient rows.
 */
export async function cronNotificationsResponse(
  request: Request,
  resolveKind: (module: string, kind: string) => PushKindMeta | undefined,
  options?: CronDeliveryOptions,
): Promise<NextResponse> {
  const expected = options?.cronSecret !== undefined ? options.cronSecret : process.env.CRON_SECRET;
  if (!verifyCronSecret(request.headers.get("authorization"), expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
  }

  const result = await deliverDueScheduledNotifications(resolveKind, options);
  return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
}

/**
 * Settles all unsettled Notifications matching `(module, settleKey)` across all recipients without
 * modifying `read_at`. Returns the number of rows settled.
 */
export async function settleNotifications(
  module: string,
  settleKey: string,
  options?: AdminOptions,
): Promise<number> {
  const db = adminClient(options);
  const { data } = check(
    await db.rpc("settle_notifications", {
      p_module: module,
      p_settle_key: settleKey,
    }),
  );
  return data;
}

/** Lists the signed-in User's Notifications newest first, 25 per page by default. */
export async function listInbox(
  supabase: Supabase,
  {
    filter = "all",
    page = 1,
    pageSize = INBOX_PAGE_SIZE,
  }: { filter?: InboxFilter; page?: number; pageSize?: number } = {},
): Promise<{ items: NotificationRow[]; hasNext: boolean }> {
  const safePage = Math.max(1, page);
  let query = supabase
    .from("notifications")
    .select("*")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range((safePage - 1) * pageSize, safePage * pageSize);

  if (filter === "unread") {
    query = query.is("read_at", null).is("settled_at", null);
  }

  const { data } = check(await query);
  return {
    items: data.slice(0, pageSize),
    hasNext: data.length > pageSize,
  };
}

/** Returns the signed-in User's unread count (`read_at is null and settled_at is null`). */
export async function unreadCount(supabase: Supabase): Promise<number> {
  const { count } = check(
    await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .is("read_at", null)
      .is("settled_at", null),
  );
  return count ?? 0;
}

/** Marks one of the signed-in User's unsettled Notifications as read. */
export async function markNotificationRead(supabase: Supabase, id: number): Promise<void> {
  check(
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", id)
      .is("settled_at", null)
      .is("read_at", null),
  );
}

/** Marks one of the signed-in User's unsettled Notifications as unread. */
export async function markNotificationUnread(supabase: Supabase, id: number): Promise<void> {
  check(
    await supabase
      .from("notifications")
      .update({ read_at: null })
      .eq("id", id)
      .is("settled_at", null),
  );
}

/** Marks all of the signed-in User's unread unsettled Notifications as read. */
export async function markAllNotificationsRead(supabase: Supabase): Promise<void> {
  check(
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .is("read_at", null)
      .is("settled_at", null),
  );
}

/**
 * Returns the runtime Web Push VAPID public key from the server environment, or null when Web Push
 * is not configured on this server. Never baked into client builds.
 */
export function getVapidPublicKey(): string | null {
  const raw = process.env.VAPID_PUBLIC_KEY?.trim();
  return raw ? raw : null;
}

/** Lists the signed-in User's saved per-kind push preference overrides. */
export async function listNotificationPreferences(
  supabase: Supabase,
): Promise<NotificationPreferenceRow[]> {
  const { data } = check(
    await supabase
      .from("notification_preferences")
      .select("user_id, module, kind, push_enabled"),
  );
  return data;
}

/** Saves (inserts or updates) one per-kind Web Push preference override for the signed-in User. */
export async function setNotificationPreference(
  supabase: Supabase,
  userId: string,
  input: { module: string; kind: string; pushEnabled: boolean },
): Promise<NotificationPreferenceRow> {
  const { data } = check(
    await supabase
      .from("notification_preferences")
      .upsert(
        {
          user_id: userId,
          module: input.module,
          kind: input.kind,
          push_enabled: input.pushEnabled,
        },
        { onConflict: "user_id,module,kind" },
      )
      .select("user_id, module, kind, push_enabled")
      .single(),
  );
  return data;
}

/**
 * Registers or updates a Web Push subscription for the signed-in User. Re-registering an existing
 * endpoint under a new signed-in User transfers ownership cleanly (shared device).
 */
export async function upsertPushSubscription(
  supabase: Supabase,
  input: PushSubscriptionInput,
): Promise<PushSubscriptionRow> {
  const { data } = check(
    await supabase.rpc("upsert_push_subscription", {
      p_endpoint: input.endpoint,
      p_p256dh: input.p256dh,
      p_auth: input.auth,
      p_locale: input.locale,
    }),
  );
  return data;
}

/**
 * Silently updates the stored `locale` of the signed-in User's push subscription when it differs.
 * Returns `true` if a row was updated, `false` if already matching or not found.
 */
export async function syncPushSubscriptionLocale(
  supabase: Supabase,
  endpoint: string,
  locale: string,
): Promise<boolean> {
  const { data } = check(
    await supabase
      .from("push_subscriptions")
      .update({ locale, updated_at: new Date().toISOString() })
      .eq("endpoint", endpoint)
      .neq("locale", locale)
      .select("id"),
  );
  return data.length > 0;
}

/** Removes only the specified device's push subscription for the signed-in User. */
export async function deletePushSubscription(
  supabase: Supabase,
  endpoint: string,
): Promise<void> {
  check(
    await supabase
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", endpoint),
  );
}

/** Returns whether the signed-in User currently has a saved subscription for `endpoint`. */
export async function hasPushSubscription(
  supabase: Supabase,
  endpoint: string,
): Promise<boolean> {
  const { count } = check(
    await supabase
      .from("push_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("endpoint", endpoint),
  );
  return (count ?? 0) > 0;
}

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

/**
 * Handles `GET /api/notifications/unread-count` for a given Supabase client: enforces active Staff
 * or Student account access (401/403) and returns `{ count }` with `Cache-Control: no-store`.
 */
export async function unreadCountResponse(supabase: Supabase): Promise<NextResponse> {
  const access = await resolveActiveViewer(supabase);
  if (access.status === "unauthenticated") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
  }
  if (access.status === "forbidden") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE_HEADERS });
  }
  const count = await unreadCount(access.supabase);
  return NextResponse.json({ count }, { status: 200, headers: NO_STORE_HEADERS });
}

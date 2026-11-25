// Core Notifications server API and inbox data layer (ADR 0005).
// Modules call `sendNotification` and `settleNotifications` (and `scheduleNotification` /
// `cancelScheduledNotification` in lib/notifications-cron.ts); inbox pages and Server Actions call
// the RLS-scoped inbox queries and mutations with the viewer's authenticated Supabase client.
import "server-only";
import { NextResponse } from "next/server";
import { check } from "@/lib/action";
import { resolveActiveViewer } from "@/lib/auth";
import type { Json, Tables } from "@/lib/database.types";
import {
  deliverNotificationPush,
  getVapidConfig,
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

export const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export type NotificationRow = Tables<"notifications">;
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
  | { type: "all_students" }
  | { type: "everyone" }
  | { type: "student"; studentId: number }
  | { type: "group"; groupId: number };

export type SendNotificationInput = {
  module: string;
  kind: string;
  /** Kind's manifest push metadata (default pushEnabled and personal-data-free push message keys). */
  kindMeta: PushKindMeta;
  audience: NotificationAudience;
  excludeUserId?: string;
  params?: Record<string, Json | undefined>;
  link: string;
  settleKey?: string;
};

export type AdminOptions = {
  /** Injectable service-role client (for tests); defaults to runtime `SUPABASE_SECRET_KEY`. */
  supabase?: Supabase;
};

export type SendNotificationOptions = AdminOptions & {
  /** Injectable Web Push transport seam (for tests); defaults to `web-push` when VAPID is configured. */
  transport?: PushTransport;
  /** Optional async task scheduler (for tests); defaults to Next.js `after()`. */
  schedule?: PushScheduler;
};

export function adminClient(options?: AdminOptions): Supabase {
  return options?.supabase ?? createAdminClient();
}

/** Maps a `NotificationAudience` to the RPC parameters shared by immediate and scheduled sends. */
export function audienceRpcParams(audience: NotificationAudience) {
  return {
    p_audience: audience.type,
    p_audience_user_id: audience.type === "user" ? audience.userId : undefined,
    p_audience_entity_id:
      audience.type === "student"
        ? audience.studentId
        : audience.type === "group"
          ? audience.groupId
          : undefined,
  };
}

/** Inserts the inbox rows for one Notification and returns them (shared with the sender). */
export async function insertNotifications(
  db: Supabase,
  input: Omit<SendNotificationInput, "kindMeta">,
): Promise<NotificationRow[]> {
  const { data } = check(
    await db.rpc("send_notifications", {
      p_module: input.module,
      p_kind: input.kind,
      ...audienceRpcParams(input.audience),
      p_exclude_user_id: input.excludeUserId,
      p_params: (input.params ?? {}) as Json,
      p_link: input.link,
      p_settle_key: input.settleKey,
    }),
  );
  return data;
}

/**
 * Resolves `input.audience` at delivery time, inserts one Notification row per active recipient
 * (skipping pending Users, unlinked student-role Users, and inactive Students), schedules
 * asynchronous Web Push delivery via Next.js `after()`, and returns the created rows.
 */
export async function sendNotification(
  input: SendNotificationInput,
  options?: SendNotificationOptions,
): Promise<NotificationRow[]> {
  const db = adminClient(options);
  const data = await insertNotifications(db, input);

  await deliverNotificationPush(data, { get: () => input.kindMeta }, {
    timing: "after-response",
    supabase: db,
    transport: options?.transport,
    schedule: options?.schedule,
  });

  return data;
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
 * Returns the runtime Web Push VAPID public key from the server environment, or null unless all
 * three VAPID env vars (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`) are configured.
 * Never baked into client builds.
 */
export function getVapidPublicKey(): string | null {
  return getVapidConfig()?.publicKey ?? null;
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

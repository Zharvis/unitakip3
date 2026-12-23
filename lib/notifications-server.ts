// Core Notifications server API and inbox data layer (ADR 0005).
// Sending, scheduling, cancelling and settling go through the Notification sender
// (lib/notification-sender.ts); inbox pages and Server Actions call the RLS-scoped inbox queries
// and mutations here with the viewer's authenticated Supabase client.
import "server-only";
import { NextResponse } from "next/server";
import { check, UserError } from "@/lib/action";
import { resolveActiveViewer } from "@/lib/auth";
import type { Tables } from "@/lib/database.types";
import { isSupportedLocale } from "@/lib/i18n/load";
import { kindMatchesShell, type Shell } from "@/lib/module-manifest";
import type { NotificationCatalog } from "@/lib/notifications";
import { getVapidConfig } from "@/lib/push-delivery";
import type { Supabase } from "@/lib/supabase";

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

export type NotificationPreferenceInput = {
  module: string;
  kind: string;
  pushEnabled: boolean;
};

export type NotificationPreferenceOptions = {
  catalog: Pick<NotificationCatalog, "get">;
  shell: Shell;
};

export type InboxFilter = "all" | "unread";

export type NotificationAudience =
  | { type: "user"; userId: string }
  | { type: "all_staff" }
  | { type: "facility_admins" }
  | { type: "all_students" }
  | { type: "everyone" }
  | { type: "student"; studentId: number }
  | { type: "group"; groupId: number };

/** A PostgREST `in` list of `values`, each quoted (settle keys hold colons). */
const inList = (values: readonly string[]) => `(${values.map((v) => `"${v.replace(/["\\]/g, "\\$&")}"`).join(",")})`;

/**
 * Lists the signed-in User's Notifications newest first, 25 per page by default, leaving out the
 * ones settled by a key in `except` (the Announcements pinned above the list, shown there instead).
 */
export async function listInbox(
  supabase: Supabase,
  {
    filter = "all",
    page = 1,
    pageSize = INBOX_PAGE_SIZE,
    except = [],
  }: { filter?: InboxFilter; page?: number; pageSize?: number; except?: readonly string[] } = {},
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
  if (except.length > 0) {
    query = query.or(`settle_key.is.null,settle_key.not.in.${inList(except)}`);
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

/**
 * Marks the signed-in User's unread, unsettled Notifications with a settle key in `keys` as read
 * (the ones for Announcements they have just seen pinned). Returns how many it marked.
 */
export async function markReadBySettleKeys(supabase: Supabase, keys: readonly string[]): Promise<number> {
  if (keys.length === 0) return 0;
  const { data } = check(
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .in("settle_key", [...keys])
      .is("settled_at", null)
      .is("read_at", null)
      .select("id"),
  );
  return data.length;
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

/**
 * Saves (inserts or updates) one per-kind Web Push preference override for the signed-in User.
 * Rejects unknown kinds or kinds that do not apply to the viewer's `shell`.
 */
export async function setNotificationPreference(
  supabase: Supabase,
  userId: string,
  input: NotificationPreferenceInput,
  options: NotificationPreferenceOptions,
): Promise<NotificationPreferenceRow> {
  const meta = options.catalog.get(input.module, input.kind);
  if (!meta || !kindMatchesShell(meta.shell, options.shell)) {
    throw new UserError("errors.generic");
  }
  const { data } = check(
    await supabase
      .from("notification_preferences")
      .upsert(
        {
          user_id: userId,
          module: meta.module,
          kind: meta.id,
          push_enabled: Boolean(input.pushEnabled),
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
  const endpoint = input.endpoint.trim();
  const p256dh = input.p256dh.trim();
  const auth = input.auth.trim();
  if (!endpoint || !p256dh || !auth || !isSupportedLocale(input.locale)) {
    throw new UserError("errors.generic");
  }
  const { data } = check(
    await supabase.rpc("upsert_push_subscription", {
      p_endpoint: endpoint,
      p_p256dh: p256dh,
      p_auth: auth,
      p_locale: input.locale,
    }),
  );
  return data;
}

/**
 * Silently updates the stored `locale` of the signed-in User's push subscription when it differs.
 * Returns `true` if a row was updated, `false` if already matching, not found, or invalid input.
 */
export async function syncPushSubscriptionLocale(
  supabase: Supabase,
  endpoint: string,
  locale: string,
): Promise<boolean> {
  const trimmed = endpoint.trim();
  if (!trimmed || !isSupportedLocale(locale)) return false;
  const { data } = check(
    await supabase
      .from("push_subscriptions")
      .update({ locale, updated_at: new Date().toISOString() })
      .eq("endpoint", trimmed)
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
  const trimmed = endpoint.trim();
  if (!trimmed) return;
  check(
    await supabase
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", trimmed),
  );
}

/** Returns whether the signed-in User currently has a saved subscription for `endpoint`. */
export async function hasPushSubscription(
  supabase: Supabase,
  endpoint: string,
): Promise<boolean> {
  const trimmed = endpoint.trim();
  if (!trimmed) return false;
  const { count } = check(
    await supabase
      .from("push_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("endpoint", trimmed),
  );
  return (count ?? 0) > 0;
}

/**
 * Handles `GET /api/notifications/unread-count` for a given Supabase client: enforces active app
 * access (resolveActiveViewer; 401/403) and returns `{ count }` with `Cache-Control: no-store`.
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

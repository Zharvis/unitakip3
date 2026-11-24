// Core Notifications server API and inbox data layer (ADR 0005).
// Modules call `sendNotification` and `settleNotifications`; inbox pages and Server Actions call
// the RLS-scoped inbox queries and mutations with the viewer's authenticated Supabase client.
import "server-only";
import { NextResponse } from "next/server";
import { check } from "@/lib/action";
import { resolveActiveViewer } from "@/lib/auth";
import type { Json, Tables } from "@/lib/database.types";
import type { Supabase } from "@/lib/supabase";
import { createAdminClient } from "@/utils/supabase/admin";

export const INBOX_PAGE_SIZE = 25;

export type NotificationRow = Tables<"notifications">;

export type InboxFilter = "all" | "unread";

export type NotificationAudience =
  | { type: "user"; userId: string }
  | { type: "all_staff" }
  | { type: "student"; studentId: number }
  | { type: "group"; groupId: number };

export type SendNotificationInput = {
  module: string;
  kind: string;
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

function adminClient(options?: AdminOptions): Supabase {
  return options?.supabase ?? createAdminClient();
}

/**
 * Resolves `input.audience` at delivery time, inserts one Notification row per active recipient
 * (skipping pending Users, unlinked student-role Users, and inactive Students), and returns the
 * created rows.
 */
export async function sendNotification(
  input: SendNotificationInput,
  options?: AdminOptions,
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

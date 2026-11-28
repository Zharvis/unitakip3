// Cron delivery of scheduled Notifications (ADR 0005). Scheduling and cancelling go through the
// Notification sender (lib/notification-sender.ts).
import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { check } from "@/lib/action";
import type { Tables } from "@/lib/database.types";
import { NO_STORE_HEADERS } from "@/lib/notifications-server";
import { deliverNotificationPush, type PushKindLookup, type PushTransport } from "@/lib/push-delivery";
import type { Supabase } from "@/lib/supabase";
import { createAdminClient } from "@/utils/supabase/admin";

export type ScheduledNotificationRow = Tables<"scheduled_notifications">;

export type CronDeliveryOptions = {
  /** Injectable service-role client (for tests); defaults to runtime `SUPABASE_SECRET_KEY`. */
  supabase?: Supabase;
  /** Injectable Web Push transport seam (for tests); defaults to `web-push` when VAPID is configured. */
  transport?: PushTransport;
  /** Injectable cron secret (for tests); defaults to runtime `process.env.CRON_SECRET`. */
  cronSecret?: string;
  /** Max due schedules to claim per invocation (defaults to DB function default of 100). */
  limit?: number;
  /** Injectable reference instant (for tests) when settling expired Announcement Notifications. */
  now?: Date | string;
};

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
 * `notifications` inbox rows, dispatches Web Push for each created recipient row, and settles
 * still-unread Notifications for Announcements whose `show_until` date has passed in facility time.
 */
export async function deliverDueScheduledNotifications(
  catalog: PushKindLookup,
  options?: Omit<CronDeliveryOptions, "cronSecret">,
): Promise<{ delivered: number; settledExpiredAnnouncements: number }> {
  const db = options?.supabase ?? createAdminClient();
  const { data: rows } = check(
    await db.rpc(
      "claim_due_scheduled_notifications",
      options?.limit !== undefined ? { p_limit: options.limit } : {},
    ),
  );

  await deliverNotificationPush(rows, catalog, {
    timing: "inline",
    supabase: db,
    transport: options?.transport,
  });

  const pAt = options?.now instanceof Date ? options.now.toISOString() : options?.now;
  const { data: settledExpiredAnnouncements } = check(
    await db.rpc(
      "settle_expired_announcement_notifications",
      pAt !== undefined ? { p_at: pAt } : {},
    ),
  );

  return { delivered: rows.length, settledExpiredAnnouncements };
}

/**
 * Handles `POST /api/cron/notifications`: validates the bearer token against runtime `CRON_SECRET`
 * (returning 401 when missing, invalid, or unset), claims due schedules atomically, and dispatches
 * Web Push for newly created recipient rows.
 */
export async function cronNotificationsResponse(
  request: Request,
  catalog: PushKindLookup,
  options?: CronDeliveryOptions,
): Promise<NextResponse> {
  const expected = options?.cronSecret !== undefined ? options.cronSecret : process.env.CRON_SECRET;
  if (!verifyCronSecret(request.headers.get("authorization"), expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
  }

  const result = await deliverDueScheduledNotifications(catalog, options);
  return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
}

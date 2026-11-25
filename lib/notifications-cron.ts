// Scheduled Notifications API and cron delivery handler (ADR 0005).
import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { check } from "@/lib/action";
import type { Json, Tables } from "@/lib/database.types";
import {
  adminClient,
  audienceRpcParams,
  NO_STORE_HEADERS,
  type AdminOptions,
  type NotificationAudience,
} from "@/lib/notifications-server";
import {
  deliverPushForNotifications,
  getVapidConfig,
  type PushKindMeta,
  type PushTransport,
} from "@/lib/push-delivery";

export type ScheduledNotificationRow = Tables<"scheduled_notifications">;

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
  /** Injectable reference instant (for tests) when settling expired Announcement Notifications. */
  now?: Date | string;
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
  const sendAt = input.sendAt instanceof Date ? input.sendAt.toISOString() : input.sendAt;
  const { data } = check(
    await db.rpc("schedule_notification", {
      p_module: input.module,
      p_kind: input.kind,
      p_send_at: sendAt,
      ...audienceRpcParams(input.audience),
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
 * `notifications` inbox rows, dispatches Web Push for each created recipient row, and settles
 * still-unread Notifications for Announcements whose `show_until` date has passed in facility time.
 */
export async function deliverDueScheduledNotifications(
  resolveKind: (module: string, kind: string) => PushKindMeta | undefined,
  options?: Omit<CronDeliveryOptions, "cronSecret">,
): Promise<{ delivered: number; settledExpiredAnnouncements: number }> {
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

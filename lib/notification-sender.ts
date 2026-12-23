// The Core's Notification sender (ADR 0005): one sender per Notification source (a Module's
// manifest, or the Core's own `coreNotifications`). Callers name only the kind, audience, params,
// link and settle key; the sender takes the module id from the source, validates the kind against
// the source's declared kinds, inserts the inbox rows and delivers Web Push.
import "server-only";
import type { ModuleManifest, NotificationKindMeta } from "@/lib/module-manifest";
import { check } from "@/lib/action";
import { coreNotifications } from "@/lib/notifications";
import type { NotificationAudience, NotificationRow } from "@/lib/notifications-server";
import {
  deliverNotificationPush,
  type PushKindLookup,
  type PushScheduler,
  type PushTransport,
} from "@/lib/push-delivery";
import type { Json, Tables } from "@/lib/database.types";
import type { Supabase } from "@/lib/supabase";
import { createAdminClient } from "@/utils/supabase/admin";

export type ScheduledNotificationRow = Tables<"scheduled_notifications">;

/**
 * What a sender is bound to: a Module's manifest, or the Core's own Notification source (which
 * declares its kinds under the same `notifications` field).
 */
export type NotificationSenderSource = Pick<ModuleManifest, "id" | "notifications">;

/** Overrides for the Core send suite only; Module code never passes them. */
export type NotificationSenderOverrides = {
  /** Web Push transport; defaults to `web-push` when VAPID is configured. */
  transport?: PushTransport;
  /** Post-response scheduler; defaults to Next.js `after()`. */
  schedule?: PushScheduler;
  /** Service-role client; defaults to the runtime admin client. */
  supabase?: Supabase;
};

export type SendInput = {
  /** One of the bound source's declared kind ids. */
  kind: string;
  audience: NotificationAudience;
  excludeUserId?: string;
  params?: Record<string, Json | undefined>;
  link: string;
  settleKey?: string;
  /** Target Facility id; scopes audience resolution and stored inbox rows. */
  facilityId?: number;
};

export type ScheduleInput = Omit<SendInput, "settleKey"> & {
  /** Delivery instant (`Date` or ISO-8601 `timestamptz`, computed via facility time). */
  sendAt: Date | string;
  /**
   * Settle key of the delivered Notification. It doubles as the cancel key: `cancel(settleKey)`
   * cancels this Notification while it is still pending.
   */
  settleKey: string;
};

export type NotificationSender = {
  /**
   * Sends a Notification now. Rejects, before any database call, for a kind the source doesn't
   * declare; otherwise it is best-effort: any failure is logged and resolves to `[]`.
   */
  send(input: SendInput): Promise<NotificationRow[]>;
  /**
   * Schedules a Notification for `sendAt`; the audience is resolved when it is delivered. Its
   * settle key is also what `cancel` matches. Rejects, before any database call, for an undeclared
   * kind, and rejects when scheduling fails.
   */
  schedule(input: ScheduleInput): Promise<ScheduledNotificationRow>;
  /** Cancels this source's pending scheduled Notifications with `settleKey`; returns how many. */
  cancel(settleKey: string, facilityId?: number): Promise<number>;
  /**
   * Settles this source's unsettled Notifications matching `settleKey` across all recipients
   * without modifying `read_at`. Best-effort: any failure is logged and resolves to `0`.
   */
  settle(settleKey: string, facilityId?: number): Promise<number>;
};

/** Creates the Notification sender bound to `source`. */
export function createNotificationSender(
  source: NotificationSenderSource,
  overrides: NotificationSenderOverrides = {},
): NotificationSender {
  const declared: readonly NotificationKindMeta[] = source.notifications ?? [];
  const lookup = (kind: string) => declared.find((k) => k.id === kind);
  const kinds: PushKindLookup = {
    get: (module, kind) => (module === source.id ? lookup(kind) : undefined),
  };
  const validate = (kind: string) => {
    if (!lookup(kind)) {
      throw new Error(`Unknown Notification kind "${source.id}:${kind}": declare it in the source's kinds.`);
    }
  };
  // Resolved per call, not at creation: Module senders are created when their module loads, and
  // the runtime admin client reads its configuration when it is created.
  const db = () => overrides.supabase ?? createAdminClient();

  return {
    async send(input) {
      validate(input.kind);
      try {
        const supabase = db();
        const rows = await insertNotifications(supabase, source.id, input);
        await deliverNotificationPush(rows, kinds, {
          timing: "after-response",
          supabase,
          transport: overrides.transport,
          schedule: overrides.schedule,
        });
        return rows;
      } catch (error) {
        // Best-effort: the caller's write has already committed (ADR 0005, the inbox is the record).
        console.error("[notifications] send failed", { module: source.id, kind: input.kind, error });
        return [];
      }
    },

    async schedule(input) {
      validate(input.kind);
      return scheduleNotification(db(), source.id, input);
    },

    async cancel(settleKey, facilityId) {
      const { data } = check(
        await db().rpc("cancel_scheduled_notification", {
          p_module: source.id,
          p_cancel_key: settleKey,
          ...(facilityId !== undefined ? { p_facility_id: facilityId } : {}),
        }),
      );
      return data;
    },

    async settle(settleKey, facilityId) {
      try {
        const { data } = check(
          await db().rpc("settle_notifications", {
            p_module: source.id,
            p_settle_key: settleKey,
            ...(facilityId !== undefined ? { p_facility_id: facilityId } : {}),
          }),
        );
        return data;
      } catch (error) {
        console.error("[notifications] settle failed", { module: source.id, settleKey, error });
        return 0;
      }
    },
  };
}

/** The RPC parameters shared by immediate and scheduled sends. */
function notificationRpcParams(module: string, input: SendInput) {
  const { audience } = input;
  return {
    p_module: module,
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
    ...(input.facilityId !== undefined ? { p_facility_id: input.facilityId } : {}),
  };
}

/**
 * Resolves the audience now, inserts one inbox row per active recipient (skipping pending Users,
 * unlinked student-role Users, inactive Students, and Guests unless the Notification is to that one
 * Guest, from a Module they have access to and links to a Guest page) and returns the rows.
 */
async function insertNotifications(db: Supabase, module: string, input: SendInput): Promise<NotificationRow[]> {
  const { data } = check(await db.rpc("send_notifications", notificationRpcParams(module, input)));
  return data;
}

/**
 * Schedules a Notification without inserting inbox rows early; the audience is resolved when it is
 * delivered. The settle key doubles as the cancel key, which is what `cancel` matches.
 */
async function scheduleNotification(
  db: Supabase,
  module: string,
  input: ScheduleInput,
): Promise<ScheduledNotificationRow> {
  const sendAt = input.sendAt instanceof Date ? input.sendAt.toISOString() : input.sendAt;
  const { data } = check(
    await db.rpc("schedule_notification", {
      ...notificationRpcParams(module, input),
      p_send_at: sendAt,
      p_cancel_key: input.settleKey,
    }),
  );
  return data;
}

/** The Core's own Notification sender, bound to `coreNotifications`: the one every Core command sends through. */
export const coreSender = createNotificationSender(coreNotifications);

// The Core's Notification sender (ADR 0005): one sender per Notification source (a Module's
// manifest, or the Core's own `coreNotifications`). Callers name only the kind, audience, params,
// link and settle key; the sender takes the module id from the source, validates the kind against
// the source's declared kinds, inserts the inbox rows and delivers Web Push.
import "server-only";
import type { ModuleManifest, NotificationKindMeta } from "@/lib/module-manifest";
import { check } from "@/lib/action";
import type { NotificationSource } from "@/lib/notifications";
import {
  adminClient,
  type NotificationAudience,
  type NotificationRow,
} from "@/lib/notifications-server";
import type { ScheduledNotificationRow } from "@/lib/notifications-cron";
import {
  deliverNotificationPush,
  type PushKindLookup,
  type PushScheduler,
  type PushTransport,
} from "@/lib/push-delivery";
import type { Json } from "@/lib/database.types";
import type { Supabase } from "@/lib/supabase";

/** What a sender is bound to: a Module's manifest, or the Core's own Notification source. */
export type NotificationSenderSource =
  | Pick<ModuleManifest, "id" | "notifications">
  | Pick<NotificationSource, "id" | "kinds">;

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
};

export type ScheduleInput = SendInput & {
  /** Delivery instant (`Date` or ISO-8601 `timestamptz`, computed via facility time). */
  sendAt: Date | string;
};

export type NotificationSender = {
  /**
   * Sends a Notification now. Throws synchronously for a kind the source doesn't declare; after
   * that it is best-effort: any failure is logged and resolves to `[]`.
   */
  send(input: SendInput): Promise<NotificationRow[]>;
  /**
   * Schedules a Notification for `sendAt`; the audience is resolved when it is delivered. Its
   * settle key is also what `cancel` matches. Throws synchronously for an undeclared kind, and
   * rejects when scheduling fails.
   */
  schedule(input: ScheduleInput): Promise<ScheduledNotificationRow>;
  /** Cancels this source's pending scheduled Notifications with `settleKey`; returns how many. */
  cancel(settleKey: string): Promise<number>;
};

/** Creates the Notification sender bound to `source`. */
export function createNotificationSender(
  source: NotificationSenderSource,
  overrides: NotificationSenderOverrides = {},
): NotificationSender {
  const declared: readonly NotificationKindMeta[] =
    "kinds" in source ? source.kinds : (source.notifications ?? []);
  const lookup = (kind: string) => declared.find((k) => k.id === kind);
  const kinds: PushKindLookup = {
    get: (module, kind) => (module === source.id ? lookup(kind) : undefined),
  };
  const validate = (kind: string) => {
    if (!lookup(kind)) {
      throw new Error(`Unknown Notification kind "${source.id}:${kind}": declare it in the source's kinds.`);
    }
  };

  return {
    send(input) {
      validate(input.kind);
      return (async () => {
        try {
          const db = overrides.supabase ?? adminClient();
          const rows = await insertNotifications(db, source.id, input);
          await deliverNotificationPush(rows, kinds, {
            timing: "after-response",
            supabase: db,
            transport: overrides.transport,
            schedule: overrides.schedule,
          });
          return rows;
        } catch (error) {
          // Best-effort: the caller's write has already committed (ADR 0005, the inbox is the record).
          console.error("[notifications] send failed", { module: source.id, kind: input.kind, error });
          return [];
        }
      })();
    },

    schedule(input) {
      validate(input.kind);
      return scheduleNotification(overrides.supabase ?? adminClient(), source.id, input);
    },

    async cancel(settleKey) {
      const db = overrides.supabase ?? adminClient();
      const { data } = check(
        await db.rpc("cancel_scheduled_notification", { p_module: source.id, p_cancel_key: settleKey }),
      );
      return data;
    },
  };
}

/** Maps a `NotificationAudience` to the RPC parameters shared by immediate and scheduled sends. */
function audienceRpcParams(audience: NotificationAudience) {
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

/**
 * Resolves the audience now, inserts one inbox row per active recipient (skipping pending Users,
 * unlinked student-role Users and inactive Students) and returns the rows.
 */
async function insertNotifications(db: Supabase, module: string, input: SendInput): Promise<NotificationRow[]> {
  const { data } = check(
    await db.rpc("send_notifications", {
      p_module: module,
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
      p_module: module,
      p_kind: input.kind,
      p_send_at: sendAt,
      ...audienceRpcParams(input.audience),
      p_exclude_user_id: input.excludeUserId,
      p_params: (input.params ?? {}) as Json,
      p_link: input.link,
      p_settle_key: input.settleKey,
      p_cancel_key: input.settleKey,
    }),
  );
  return data;
}

// Duties' Notification kinds (ADR 0005, Spec #134, Ticket #140): kind ids, per-Student settle key,
// inbox renderers, and the one Notification sender bound to Duties' manifest. Duties dispatches
// strictly from inside its own server-only commands (`plans.ts` and `duty-types.ts`), never from
// Server Actions.
import "server-only";
import { createNotificationSender, type NotificationSenderOverrides } from "@/lib/notification-sender";
import type { NotificationRenderer } from "@/lib/notifications";
import { settleNotifications } from "@/lib/notifications-server";
import { manifest } from "@/modules/duties/manifest";

export const DUTIES_UPDATED = "duties_updated";
export const DUTIES_CLEARED = "duties_cleared";
export const DUTIES_STUDENT_LINK = "/me/duties";

/** Per-Student settle key ensuring at most one current unread Duty Notification per Student. */
export const dutyStudentSettleKey = (studentId: number) => `duties:student:${studentId}`;

/** Duties' Notification sender: the module id and kinds come from its manifest. */
export const dutiesNotificationSender = createNotificationSender(manifest);

export type DutyNotificationTarget = {
  studentId: number;
  dutyNames: readonly string[];
};

export type DutyNotificationOptions = {
  /** Optional Notification delivery overrides (PushTransport / PushScheduler / admin client) for tests. */
  notifications?: NotificationSenderOverrides;
};

/**
 * Settles any prior unread Duties Notification for each affected active Student and sends one
 * consolidated immediate Notification (`duties_updated` or `duties_cleared`) linking to `/me/duties`.
 *
 * Best-effort: runs after the database write has already committed, so settle/send errors are logged
 * and never fail the command or block other affected Students.
 */
export async function notifyAffectedDutyStudents(
  targets: readonly DutyNotificationTarget[],
  options?: DutyNotificationOptions,
): Promise<void> {
  if (targets.length === 0) return;

  const sender = options?.notifications
    ? createNotificationSender(manifest, options.notifications)
    : dutiesNotificationSender;
  const settleOpts = options?.notifications?.supabase
    ? { supabase: options.notifications.supabase }
    : undefined;

  for (const target of targets) {
    const settleKey = dutyStudentSettleKey(target.studentId);
    try {
      await settleNotifications(manifest.id, settleKey, settleOpts);
    } catch (error) {
      console.error("[notifications] settle failed", {
        module: manifest.id,
        settleKey,
        error,
      });
    }

    const hasDuties = target.dutyNames.length > 0;
    await sender.send({
      kind: hasDuties ? DUTIES_UPDATED : DUTIES_CLEARED,
      audience: { type: "student", studentId: target.studentId },
      params: hasDuties ? { dutyNames: [...target.dutyNames] } : {},
      link: DUTIES_STUDENT_LINK,
      settleKey,
    });
  }
}

function dutyNamesParam(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names: string[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed.length > 0) names.push(trimmed);
    }
  }
  return names;
}

/** Inbox renderers registered with the Core Notification catalog via `registryEntry`. */
export const dutiesNotifications: Record<string, NotificationRenderer> = {
  [DUTIES_UPDATED](params, { locale, t }) {
    const names = dutyNamesParam(params.dutyNames);
    if (names.length === 0) {
      return {
        title: t("duties.notifications.updated.inboxTitle"),
        body: t("duties.notifications.updated.inboxBodyFallback"),
      };
    }
    const duties = new Intl.ListFormat(locale, { type: "conjunction", style: "long" }).format(names);
    return {
      title: t("duties.notifications.updated.inboxTitle"),
      body: t("duties.notifications.updated.inboxBody", { count: names.length, duties }),
    };
  },

  [DUTIES_CLEARED](_params, { t }) {
    return {
      title: t("duties.notifications.cleared.inboxTitle"),
      body: t("duties.notifications.cleared.inboxBody"),
    };
  },
};

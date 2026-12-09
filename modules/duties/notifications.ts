// Duties' Notification kinds (ADR 0005, Spec #134, Ticket #140): kind ids, per-Student settle key,
// inbox renderers, and the one Notification sender bound to Duties' manifest. Duties dispatches
// strictly from inside its own server-only commands (`plans.ts` and `duty-types.ts`), never from
// Server Actions.
import "server-only";
import { createNotificationSender } from "@/lib/notification-sender";
import type { NotificationRenderer } from "@/lib/notifications";
import { DUTIES_CLEARED, DUTIES_UPDATED, manifest } from "@/modules/duties/manifest";
import { parseChangedStudents, type ChangedStudent } from "@/modules/duties/plans-model";

export { DUTIES_CLEARED, DUTIES_UPDATED };
export const DUTIES_STUDENT_LINK = "/me/duties";

/** Per-Student settle key ensuring at most one current unread Duty Notification per Student. */
export const dutyStudentSettleKey = (studentId: number) => `duties:student:${studentId}`;

/** Duties' Notification sender: the module id and kinds come from its manifest. */
export const dutiesNotificationSender = createNotificationSender(manifest);

export type DutyNotificationTarget = {
  studentId: number;
  dutyNames: readonly string[];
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
): Promise<void> {
  if (targets.length === 0) return;

  for (const target of targets) {
    const settleKey = dutyStudentSettleKey(target.studentId);
    await dutiesNotificationSender.settle(settleKey);

    const hasDuties = target.dutyNames.length > 0;
    await dutiesNotificationSender.send({
      kind: hasDuties ? DUTIES_UPDATED : DUTIES_CLEARED,
      audience: { type: "student", studentId: target.studentId },
      params: hasDuties ? { dutyNames: [...target.dutyNames] } : {},
      link: DUTIES_STUDENT_LINK,
      settleKey,
    });
  }
}

/**
 * Notifies the active Students whose Duties a Duty plan write changed, given the `changed_students`
 * array the write's SQL function returned (already narrowed to active Students by
 * `duty_changes_for_active_students`). Returns the parsed changes. Call after the write committed.
 */
export async function notifyChangedDutyStudents(rawChangedStudents: unknown): Promise<ChangedStudent[]> {
  const changedStudents = parseChangedStudents(rawChangedStudents);
  await notifyAffectedDutyStudents(changedStudents);
  return changedStudents;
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

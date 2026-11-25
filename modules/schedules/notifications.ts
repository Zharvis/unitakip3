// Schedules' Notification kinds (ADR 0005): kind ids, the Uni plan submission settle key, the inbox
// renderers, and the one Notification sender bound to Schedules' manifest. Schedules sends only
// from inside its own commands (`uni-plan-submission.ts`), never from Server Actions.
import "server-only";
import { createNotificationSender } from "@/lib/notification-sender";
import type { NotificationRenderer } from "@/lib/notifications";
import { manifest } from "@/modules/schedules/manifest";

export const UNI_PLAN_SUBMISSION_WAITING = "uni_plan_submission_waiting";
export const UNI_PLAN_SUBMISSION_CONFIRMED = "uni_plan_submission_confirmed";
export const UNI_PLAN_SUBMISSION_REJECTED = "uni_plan_submission_rejected";

/** Settle key shared between the waiting Notification and the DB settling trigger on `uni_plan_submissions`. */
export const uniPlanSubmissionSettleKey = (submissionId: number) => `uni-plan-submission:${submissionId}`;

/** Schedules' Notification sender: the module id and kinds come from its manifest. */
export const schedulesNotificationSender = createNotificationSender(manifest);

function strParam(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Inbox renderers registered with the Core Notification catalog via `registryEntry`. */
export const schedulesNotifications: Record<string, NotificationRenderer> = {
  [UNI_PLAN_SUBMISSION_WAITING](params, { t }) {
    const first = strParam(params.firstName);
    const last = strParam(params.lastName);
    const name = first && last ? t("common.fullName", { first, last }) : first || last;
    return {
      title: t("schedules.notifications.uniPlanWaiting.inboxTitle"),
      body: name
        ? t("schedules.notifications.uniPlanWaiting.inboxBody", { name })
        : t("schedules.notifications.uniPlanWaiting.pushBody"),
    };
  },

  [UNI_PLAN_SUBMISSION_CONFIRMED](_params, { t }) {
    return {
      title: t("schedules.notifications.uniPlanConfirmed.inboxTitle"),
      body: t("schedules.notifications.uniPlanConfirmed.inboxBody"),
    };
  },

  [UNI_PLAN_SUBMISSION_REJECTED](params, { t }) {
    const hasReason = params.hasReason === true;
    return {
      title: t("schedules.notifications.uniPlanRejected.inboxTitle"),
      body: hasReason
        ? t("schedules.notifications.uniPlanRejected.inboxBodyWithReason")
        : t("schedules.notifications.uniPlanRejected.inboxBody"),
    };
  },
};

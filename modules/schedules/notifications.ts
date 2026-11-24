// Schedules' Notification kinds: inbox renderers and helpers for Uni plan submissions (ADR 0005).
import "server-only";
import { check } from "@/lib/action";
import type { NotificationRenderer } from "@/lib/notifications";
import {
  sendNotification,
  type PushKindMeta,
  type SendNotificationOptions,
} from "@/lib/notifications-server";
import type { Supabase } from "@/lib/supabase";
import { manifest } from "@/modules/schedules/manifest";

export const UNI_PLAN_SUBMISSION_WAITING = "uni_plan_submission_waiting";
export const UNI_PLAN_SUBMISSION_CONFIRMED = "uni_plan_submission_confirmed";
export const UNI_PLAN_SUBMISSION_REJECTED = "uni_plan_submission_rejected";

/** Settle key shared between `sendNotification` and the DB settling trigger on `uni_plan_submissions`. */
export const uniPlanSubmissionSettleKey = (submissionId: number) => `uni-plan-submission:${submissionId}`;

function schedulesKindMeta(id: string): PushKindMeta {
  const found = manifest.notifications.find((kind) => kind.id === id);
  if (!found) {
    throw new Error(`Unknown Schedules Notification kind: "${id}"`);
  }
  return found;
}

/** Sends a `uni_plan_submission_waiting` Notification to all Staff with a snapshot of the Student's name. */
export async function notifySubmissionWaiting(
  supabase: Supabase,
  submissionId: number,
  options?: SendNotificationOptions,
): Promise<void> {
  const { data } = check(
    await supabase
      .from("uni_plan_submissions")
      .select("student:students(first_name, last_name)")
      .eq("id", submissionId)
      .single(),
  );
  const student = data.student;
  await sendNotification(
    {
      module: "schedules",
      kind: UNI_PLAN_SUBMISSION_WAITING,
      kindMeta: schedulesKindMeta(UNI_PLAN_SUBMISSION_WAITING),
      audience: { type: "all_staff" },
      params: student ? { firstName: student.first_name, lastName: student.last_name } : {},
      link: `/submissions/${submissionId}`,
      settleKey: uniPlanSubmissionSettleKey(submissionId),
    },
    options,
  );
}

/** Sends a `uni_plan_submission_confirmed` Notification to the Student's Student account. */
export async function notifySubmissionConfirmed(
  supabase: Supabase,
  submissionId: number,
  options?: SendNotificationOptions,
): Promise<void> {
  const { data } = check(
    await supabase
      .from("uni_plan_submissions")
      .select("student_id")
      .eq("id", submissionId)
      .single(),
  );
  await sendNotification(
    {
      module: "schedules",
      kind: UNI_PLAN_SUBMISSION_CONFIRMED,
      kindMeta: schedulesKindMeta(UNI_PLAN_SUBMISSION_CONFIRMED),
      audience: { type: "student", studentId: data.student_id },
      link: "/me/week/uni-plan",
    },
    options,
  );
}

/**
 * Sends a `uni_plan_submission_rejected` Notification to the Student's Student account.
 * Only stores `hasReason: boolean` in params (never the free-text rejection reason).
 */
export async function notifySubmissionRejected(
  supabase: Supabase,
  submissionId: number,
  reason: string | null,
  options?: SendNotificationOptions,
): Promise<void> {
  const { data } = check(
    await supabase
      .from("uni_plan_submissions")
      .select("student_id")
      .eq("id", submissionId)
      .single(),
  );
  await sendNotification(
    {
      module: "schedules",
      kind: UNI_PLAN_SUBMISSION_REJECTED,
      kindMeta: schedulesKindMeta(UNI_PLAN_SUBMISSION_REJECTED),
      audience: { type: "student", studentId: data.student_id },
      params: { hasReason: Boolean(reason?.trim()) },
      link: "/me/week/uni-plan",
    },
    options,
  );
}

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

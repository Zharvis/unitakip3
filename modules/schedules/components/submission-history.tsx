"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Badge, Empty } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import type { HistoryItem } from "@/modules/schedules/uni-plan-submission";
import { STATUS_TONE } from "@/modules/schedules/uni-plan-submission-limits";

/**
 * A student's decided Uni plan submissions, newest first. Staff get a link to each one's review
 * page (`linked`); the student's own page lists them without.
 */
export function SubmissionHistory({
  items,
  linked = false,
}: {
  items: HistoryItem[];
  linked?: boolean;
}) {
  const { t, f } = useI18n();
  if (items.length === 0) return <Empty>{t("students.account.noHistory")}</Empty>;
  return (
    <ul className="flex flex-col divide-y divide-line text-sm">
      {items.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
          <Badge tone={STATUS_TONE[s.status]}>{t(`submissions.status.${s.status}`)}</Badge>
          <span className="text-xs text-mute tabular-nums">
            {t("submissions.submittedAt", { time: f.dateTime(s.submitted_at) })}
          </span>
          {s.reviewed_at && (
            <span>
              {t(s.status === "rejected" ? "submissions.rejectedBy" : "submissions.confirmedBy", {
                name: s.reviewer ?? "—",
                time: f.dateTime(s.reviewed_at),
              })}
            </span>
          )}
          {s.withdrawnAt && <span>{t("students.account.withdrawnAt", { time: f.dateTime(s.withdrawnAt) })}</span>}
          {s.reason && <span className="text-mute">{t("submissions.reasonIs", { reason: s.reason })}</span>}
          {linked && (
            <Link href={`/submissions/${s.publicId}`} className="ms-auto inline-flex items-center gap-1 text-xs underline">
              {t("students.account.view")}
              <ArrowRight className="size-3 rtl:rotate-180" aria-hidden />
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}

import "server-only";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Badge, Card, Empty, btn } from "@/components/ui";
import type { StudentPanelProps } from "@/modules/registry";
import { MarkBadge } from "../components/mark-icon";
import { RateValue } from "../components/rate-value";
import * as report from "../report";
import { studentHref } from "../report-period";

/**
 * Attendance's Student panel (ADR 0011), on the Student page: the Student's Attendance rate for
 * the current Cycle (or the current month when no Cycle covers today) and the latest Roll calls
 * they were in with their marks, linking to their attendance page, which opens on the same period
 * and so on the same rate. A Student in no Roll call reads "no marks yet"; an inactive Student
 * keeps theirs. The page has already found the Student.
 */
export async function StudentPanel({ supabase, i18n, student }: StudentPanelProps) {
  const { t, f } = i18n;
  const data = await report.forStudentPanel(supabase, student.id);
  // Attendance's settings are staff's to read, and the Student page is staff only.
  if (!data) return null;
  const { period, levels, rate, latest } = data;
  const none = latest.length === 0;

  return (
    <Card
      title={t("attendance.report.rate")}
      actions={
        <Link href={studentHref(student.publicId, { period })} className={btn.secondary}>
          {t("attendance.panel.all")}
          <ArrowRight aria-hidden className="rtl:rotate-180" />
        </Link>
      }
    >
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {rate ? (
            <RateValue t={t} value={rate.percent} counted={rate.counted} levels={levels} />
          ) : (
            <span className="text-mute">{t("attendance.report.noRate")}</span>
          )}
          <span className="text-mute">
            {t("attendance.report.caption", { from: f.isoDate(period.from), to: f.isoDate(period.to) })}
          </span>
        </div>
        {!none && <p className="text-xs text-mute">{t("attendance.panel.rateNote")}</p>}
      </div>

      <h3 className="mt-4 mb-1 text-sm font-bold text-ink-strong">{t("attendance.panel.latest")}</h3>
      {none ? (
        <Empty>{t("attendance.panel.empty")}</Empty>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {latest.map((rc) => (
            <li key={rc.rollCallId}>
              <Link
                href={`/attendance/${rc.rollCallPublicId}`}
                className="flex flex-col gap-1 py-2.5 hover:bg-surface-hover sm:flex-row sm:items-center sm:gap-3"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-center gap-2 font-semibold">
                    <span className={`truncate ${rc.title ? "" : "text-mute"}`}>{rc.title ?? t("attendance.untitled")}</span>
                    {rc.status === "open" && <Badge tone="amber">{t("attendance.status.open")}</Badge>}
                  </span>
                  <span className="text-xs text-mute">{f.dateTime(rc.startedAt)}</span>
                  {rc.note && <span className="text-xs text-ink">{rc.note}</span>}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold">
                  {rc.mark ? (
                    <>
                      <MarkBadge mark={rc.mark} />
                      {rc.mark.name}
                    </>
                  ) : (
                    <span className="text-mute">{t("attendance.take.unmarked")}</span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

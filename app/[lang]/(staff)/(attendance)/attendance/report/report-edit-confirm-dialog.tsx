"use client";

import { ArrowRight, Check, Loader2, RefreshCw } from "lucide-react";
import { Dialog } from "@/components/dialog";
import { Badge, btn, Notice } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { MarkBadge } from "@/modules/attendance/components/mark-icon";
import type { WeightedMark } from "@/modules/attendance/lists";
import {
  cellCoordKey,
  resolveConflictDetails,
  type MatrixEditDiff,
} from "@/modules/attendance/report-matrix-edit";
import type { BatchMarkConflict } from "@/modules/attendance/roll-calls";

function MarkValue({ mark }: { mark: WeightedMark | undefined }) {
  const { t } = useI18n();
  if (mark) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
        <MarkBadge mark={mark} />
        <span>{mark.name}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-mute">
      <span
        aria-hidden
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-sunken text-xs text-faint"
      >
        —
      </span>
      <span>{t("attendance.take.unmarked")}</span>
    </span>
  );
}

/**
 * Confirmation modal listing every net change in the Report matrix grouped chronologically by Roll
 * call before atomically saving to the database.
 */
export function ReportEditConfirmDialog({
  diff,
  markById,
  saving,
  error,
  conflicts,
  onClose,
  onConfirm,
  onReload,
}: {
  diff: MatrixEditDiff;
  markById: ReadonlyMap<number, WeightedMark>;
  saving: boolean;
  error: string | null;
  conflicts: readonly BatchMarkConflict[];
  onClose: () => void;
  onConfirm: () => void;
  onReload: () => void;
}) {
  const { t, f } = useI18n();
  const hasConflicts = conflicts.length > 0;
  const conflictDetails = resolveConflictDetails(diff, conflicts);

  return (
    <Dialog title={t("attendance.report.confirmTitle")} onClose={saving ? () => {} : onClose}>
      <p className="text-sm text-mute">
        {t("attendance.report.confirmSummary", {
          changes: diff.totalChanges,
          rollCalls: diff.rollCalls.length,
        })}
      </p>

      {error && <Notice tone="danger">{error}</Notice>}

      {hasConflicts && (
        <div role="alert" className="rounded-2xl border border-danger-border bg-danger-soft px-4 py-3 text-sm font-semibold text-danger">
          <p>{t("attendance.report.saveConflict")}</p>
          {conflictDetails.items.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 ps-5 text-xs font-medium">
              {conflictDetails.items.map((item) => (
                <li key={cellCoordKey(item)}>
                  {t("attendance.report.saveConflictCell", {
                    student: item.studentName,
                    rollCall: item.rollCallTitle ?? t("attendance.untitled"),
                    date: f.dateTime(item.startedAt),
                  })}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="max-h-[50dvh] overflow-y-auto overscroll-contain rounded-[var(--radius-card)] border border-line bg-ground/60 p-3">
        <ul className="flex flex-col gap-3">
          {diff.rollCalls.map((rc) => (
            <li key={rc.rollCallId} className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-1">
                <span className="text-xs font-bold text-ink-strong">
                  {rc.title ?? t("attendance.untitled")}
                </span>
                <span className="text-xs text-mute">{f.dateTime(rc.startedAt)}</span>
              </div>
              <ul className="flex flex-col gap-1.5">
                {rc.changes.map((c) => {
                  const oldMark = c.oldMarkId !== null ? markById.get(c.oldMarkId) : undefined;
                  const newMark = c.newMarkId !== null ? markById.get(c.newMarkId) : undefined;
                  const isConflicting = conflictDetails.conflictKeys.has(
                    cellCoordKey({ rollCallId: rc.rollCallId, studentId: c.studentId }),
                  );
                  return (
                    <li
                      key={c.studentId}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 shadow-[var(--shadow-card)] ${
                        isConflicting ? "bg-danger-soft/40 ring-1 ring-danger-border" : "bg-surface"
                      }`}
                    >
                      <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                        <span className="truncate">{c.studentName}</span>
                        {!c.isActive && <Badge>{t("common.inactive")}</Badge>}
                        {isConflicting && <Badge tone="danger">{t("attendance.report.conflictBadge")}</Badge>}
                      </span>
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        <MarkValue mark={oldMark} />
                        <ArrowRight aria-hidden className="size-3.5 shrink-0 text-mute rtl:rotate-180" />
                        <span className="sr-only">{t("attendance.report.confirmArrow")}</span>
                        <MarkValue mark={newMark} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" data-autofocus disabled={saving} onClick={onClose} className={btn.secondary}>
          {t("attendance.report.backToEditing")}
        </button>
        {hasConflicts ? (
          <button type="button" disabled={saving} onClick={onReload} className={btn.primary}>
            <RefreshCw aria-hidden />
            {t("attendance.report.reloadReport")}
          </button>
        ) : (
          <button type="button" disabled={saving || diff.totalChanges === 0} onClick={onConfirm} className={btn.primary}>
            {saving ? <Loader2 aria-hidden className="animate-spin" /> : <Check aria-hidden />}
            {saving ? t("attendance.report.saving") : t("attendance.report.confirmAndSave")}
          </button>
        )}
      </div>
    </Dialog>
  );
}

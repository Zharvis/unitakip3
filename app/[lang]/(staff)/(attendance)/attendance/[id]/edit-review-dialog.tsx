"use client";

import { ArrowRight, Check, Loader2, RefreshCw } from "lucide-react";
import { Badge, Notice } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useI18n } from "@/lib/i18n/client";
import { MarkValue } from "@/modules/attendance/components/mark-value";
import type { RowChange } from "@/modules/attendance/roll-call-edit";
import type { Mark, Row } from "./roll-call-row";

function Arrow() {
  const { t } = useI18n();
  return (
    <>
      <ArrowRight aria-hidden className="size-3.5 shrink-0 text-mute rtl:rotate-180" />
      <span className="sr-only">{t("attendance.report.confirmArrow")}</span>
    </>
  );
}

function NoteValue({ note }: { note: string | null }) {
  const { t } = useI18n();
  return note ? (
    <span className="min-w-0 break-words text-xs font-semibold text-ink">{note}</span>
  ) : (
    <span className="text-xs font-semibold text-mute">{t("attendance.take.reviewNoNote")}</span>
  );
}

/**
 * The review before a saved Roll call's corrections are saved, as on the Report matrix: each changed
 * student with their mark and note from what they were to what they will be. After a conflicted
 * save it names the students someone else changed meanwhile and offers to reload instead.
 */
export function EditReviewDialog({
  changes,
  conflicts,
  markOf,
  saving,
  error,
  onClose,
  onConfirm,
  onReload,
}: {
  changes: readonly RowChange<Row>[];
  /** The students someone else changed first, after a conflicted save; null otherwise. */
  conflicts: ReadonlySet<number> | null;
  markOf: (id: number | null) => Mark | null;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
  onReload: () => void;
}) {
  const { t } = useI18n();

  return (
    <Dialog title={t("attendance.take.reviewTitle")} onClose={saving ? () => {} : onClose}>
      <p className="text-sm text-mute">{t("attendance.take.reviewSummary", { count: changes.length })}</p>

      {error && <Notice tone="danger">{error}</Notice>}
      {conflicts && <Notice tone="danger">{t("attendance.take.editConflict")}</Notice>}

      <ScrollArea
        className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-ground/60"
        viewportClassName="max-h-[50dvh]"
        contentClassName="p-3"
      >
        <ul className="flex flex-col gap-1.5">
          {changes.map(({ row, mark, note }) => {
            const conflicted = conflicts?.has(row.studentId) ?? false;
            return (
              <li
                key={row.studentId}
                className={`flex flex-col gap-1 rounded-lg px-2.5 py-1.5 shadow-[var(--shadow-card)] ${
                  conflicted ? "bg-danger-soft/40 ring-1 ring-danger-border" : "bg-surface"
                }`}
              >
                <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                  <span className="truncate">{row.name}</span>
                  {conflicted && <Badge tone="danger">{t("attendance.report.conflictBadge")}</Badge>}
                </span>
                {mark && (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <MarkValue mark={markOf(mark.from)} />
                    <Arrow />
                    <MarkValue mark={markOf(mark.to)} />
                  </span>
                )}
                {note && (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-mute">{t("attendance.take.reviewNote")}:</span>
                    <NoteValue note={note.from} />
                    <Arrow />
                    <NoteValue note={note.to} />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </ScrollArea>

      <div className="flex flex-wrap justify-end gap-2">
        {/* Saving disables these while one of them has the focus, which must stay in the dialog. */}
        <Button variant="secondary" data-autofocus disabled={saving} focusableWhenDisabled onClick={onClose}>
          {t("attendance.report.backToEditing")}
        </Button>
        {conflicts ? (
          <Button variant="primary" disabled={saving} onClick={onReload}>
            <RefreshCw aria-hidden />
            {t("attendance.take.reload")}
          </Button>
        ) : (
          <Button variant="primary" disabled={saving} focusableWhenDisabled onClick={onConfirm}>
            {saving ? <Loader2 aria-hidden className="animate-spin" /> : <Check aria-hidden />}
            {saving ? t("attendance.report.saving") : t("attendance.report.confirmAndSave")}
          </Button>
        )}
      </div>
    </Dialog>
  );
}

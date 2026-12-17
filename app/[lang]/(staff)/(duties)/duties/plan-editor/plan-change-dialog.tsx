"use client";

import { LoaderCircle, Save } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import type { Message } from "@/lib/i18n/core";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { DutyPlanStudent, PlanChange } from "@/modules/duties/plans-model";
import { ScrollArea } from "@/components/ui/scroll-area";

/**
 * The confirmation popup before an edit to a published Duty plan is saved (ADR 0014). It lists
 * exactly what `change` (from `diffPlanVersions`) holds: the old and new title and publish time,
 * each changed Student with the Duty types added and removed (canonical Duty order), and who is
 * notified (nobody for an archived plan).
 */
export function PlanChangeDialog({
  change,
  students,
  dutyTypes,
  formatFullName,
  saving,
  error,
  renumbers = true,
  onConfirm,
  onClose,
}: {
  change: PlanChange;
  /** Whether a new publish time renumbers rounds (not for a Planned round, which has no number). */
  renumbers?: boolean;
  students: readonly DutyPlanStudent[];
  dutyTypes: readonly DutyType[];
  formatFullName: (student: DutyPlanStudent) => string;
  saving: boolean;
  error: Message | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t, f } = useI18n();
  const studentById = new Map(students.map((s) => [s.id, s]));
  const nameOf = (id: number) => {
    const student = studentById.get(id);
    return student ? formatFullName(student) : `#${id}`;
  };
  const dutyById = new Map(dutyTypes.map((d) => [d.id, d]));
  const duties = (ids: readonly number[]) =>
    ids.map((id) => {
      const d = dutyById.get(id);
      return d ? `${d.code} (${d.name})` : `#${id}`;
    }).join(", ");
  const titleText = (title: string | null) => title ?? t("duties.planEdit.untitled");
  const timeText = (iso: string | null) => (iso ? f.dateTime(iso) : "—");

  return (
    <Dialog title={t("duties.planEdit.confirmTitle")} onClose={onClose} swipeToClose>
      <div className="flex flex-col gap-4 text-sm">
        {(change.title || change.publishedAt) && (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
            {change.title && (
              <>
                <dt className="font-semibold text-mute">{t("duties.planEdit.changeTitle")}</dt>
                <dd className="text-ink">
                  <span className="line-through decoration-faint">{titleText(change.title.before)}</span>
                  {" → "}
                  <span className="font-bold text-ink-strong">{titleText(change.title.after)}</span>
                </dd>
              </>
            )}
            {change.publishedAt && (
              <>
                <dt className="font-semibold text-mute">{t("duties.planEdit.changePublishedAt")}</dt>
                <dd className="text-ink">
                  <span className="line-through decoration-faint">{timeText(change.publishedAt.before)}</span>
                  {" → "}
                  <span className="font-bold text-ink-strong">{timeText(change.publishedAt.after)}</span>
                </dd>
              </>
            )}
          </dl>
        )}
        {change.publishedAt && renumbers && <p className="text-warn">{t("duties.planEdit.renumber")}</p>}

        {change.students.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="font-semibold text-ink-strong">
              {t("duties.planEdit.changeStudents", { count: change.students.length })}
            </p>
            <ScrollArea viewportClassName="max-h-[40dvh]">
              <ul className="flex flex-col gap-1.5">
              {change.students.map((s) => (
                <li key={s.studentId} className="rounded-xl bg-sunken px-3 py-2">
                  <p className="font-semibold text-ink">{nameOf(s.studentId)}</p>
                  {s.addedDutyTypeIds.length > 0 && (
                    <p className="text-xs text-ok">{t("duties.planEdit.added", { duties: duties(s.addedDutyTypeIds) })}</p>
                  )}
                  {s.removedDutyTypeIds.length > 0 && (
                    <p className="text-xs text-danger">
                      {t("duties.planEdit.removed", { duties: duties(s.removedDutyTypeIds) })}
                    </p>
                  )}
                </li>
              ))}
            </ul>
            </ScrollArea>
          </div>
        )}

        <p className="text-mute">
          {t("duties.planEdit.notified", {
            count: change.notifiedStudentIds.length,
            names: change.notifiedStudentIds.map(nameOf).join(", "),
          })}
        </p>

        {error && <Notice tone="danger">{t.message(error)}</Notice>}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose} data-autofocus>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={onConfirm} disabled={saving}>
            {saving ? <LoaderCircle className="motion-safe:animate-spin" aria-hidden /> : <Save aria-hidden />}
            {t("duties.planEdit.confirmSave")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

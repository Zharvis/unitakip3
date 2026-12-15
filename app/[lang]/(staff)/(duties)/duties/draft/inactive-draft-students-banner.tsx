"use client";

import { LoaderCircle, X } from "lucide-react";
import { Badge } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import type { DutyPlanStudent } from "@/modules/duties/plans-model";
import type { InactiveStudentDraftGroup } from "@/modules/duties/workspace-model";

/** Blocking banner when any Student in the draft has become inactive, with a Remove per Student. */
export function InactiveDraftStudentsBanner({
  inactiveStudents,
  isSaving,
  fullName,
  onRemove,
}: {
  inactiveStudents: readonly InactiveStudentDraftGroup[];
  isSaving: (studentId: number) => boolean;
  fullName: (student: DutyPlanStudent) => string;
  onRemove: (studentId: number) => void;
}) {
  const { t } = useI18n();
  return (
    <section
      role="alert"
      className="rounded-[var(--radius-room)] bg-danger-soft p-4 print:hidden"
    >
      <p className="text-sm font-bold text-danger">{t("duties.draft.inactiveBannerTitle")}</p>
      <p className="mt-1 text-xs text-danger">{t("duties.draft.inactiveBannerNote")}</p>
      <ul className="mt-3 flex flex-col gap-2">
        {inactiveStudents.map(({ student, dutyTypes: studentDuties }) => {
          const busy = isSaving(student.id);
          return (
            <li
              key={student.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2 text-sm shadow-[var(--shadow-card)]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-ink">{fullName(student)}</span>
                <Badge tone="danger">{t("duties.badges.inactive")}</Badge>
                {studentDuties.map((dutyType) => (
                  <span
                    key={dutyType.id}
                    className="inline-flex items-center gap-1 text-xs text-mute"
                  >
                    <span>·</span>
                    <span className="rounded-full bg-sunken px-1.5 py-0.5 font-bold text-ink-strong">
                      {dutyType.code}
                    </span>
                    <span>{dutyType.name}</span>
                  </span>
                ))}
              </div>
              <Button
                disabled={busy}
                onClick={() => onRemove(student.id)}
                variant="danger"
              >
                {busy ? (
                  <LoaderCircle className="motion-safe:animate-spin" aria-hidden />
                ) : (
                  <X aria-hidden />
                )}
                {t("duties.draft.remove")}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

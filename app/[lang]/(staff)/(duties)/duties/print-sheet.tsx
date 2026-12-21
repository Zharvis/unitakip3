"use client";

import { useMemo } from "react";
import { useI18n } from "@/lib/i18n/client";
import { dutyAreaHeading, dutyAreaKey, groupByDutyArea } from "@/modules/duties/duty-order";
import type { DutyPlanStudent } from "@/modules/duties/plans-model";
import type {
  RoundDutyReadout,
  RoundReadoutSubView,
  RoundSource,
  RoundStudentReadout,
} from "@/modules/duties/workspace-model";
import { useDutiesLocale } from "./use-duties-workspace";

/**
 * The paper the Current round readout prints (#338): one A4 sheet to hang on the wall. It heads
 * with the facility, "Duty plan" and the date the plan is valid from (no number, no publisher),
 * packs the selected view into columns (By duty grouped by Duty area, By student with codes), and
 * ends with a key of the codes. Hidden on screen; the screen readout is hidden on paper. Its pages
 * are the A4 `duties-sheet` pages of `app/globals.css`; other prints keep the printer's paper.
 */
export function PrintSheet({
  round,
  facilityName,
  subView,
  studentModel,
  dutyModel,
}: {
  round: Pick<RoundSource, "kind" | "plan">;
  facilityName: string | null;
  subView: RoundReadoutSubView;
  studentModel: RoundStudentReadout;
  dutyModel: RoundDutyReadout;
}) {
  const { t, f } = useI18n();
  const { formatFullName } = useDutiesLocale();
  const areas = useMemo(() => groupByDutyArea(dutyModel.rows, (row) => row.dutyType), [dutyModel.rows]);
  const legend = areas.groups.flatMap((g) => g.items.map((row) => row.dutyType));

  const customTitle = round.plan.title?.trim();
  const title = customTitle ? t("duties.printSheet.titleNamed", { title: customTitle }) : t("duties.printSheet.title");
  const validity =
    round.kind === "draft" || !round.plan.publishedAt
      ? t("duties.currentRound.draftPreviewMeta")
      : t("duties.printSheet.validFrom", { date: f.date(round.plan.publishedAt) });

  // Plain text: names joined with f.list, codes with a plain comma (no stray space before it).
  const name = (s: DutyPlanStudent) =>
    s.isActive ? formatFullName(s) : `${formatFullName(s)} (${t("duties.badges.inactive")})`;

  return (
    <div className="hidden text-[10pt] leading-snug text-ink [page:duties-sheet] print:block">
      <header data-print-header className="mb-3 flex items-end justify-between gap-4 border-b border-line-strong pb-2">
        <div className="min-w-0">
          {facilityName && <p className="text-[10pt] text-mute">{facilityName}</p>}
          <h1 className="text-[16pt] font-bold text-ink-strong">{title}</h1>
        </div>
        <p className="shrink-0 text-[10pt] font-semibold text-ink-strong">{validity}</p>
      </header>

      <div data-print-body>
        {subView === "byDuty" ? (
          dutyModel.rows.length === 0 ? (
            <p className="text-mute">{t("duties.filters.noMatch")}</p>
          ) : (
            <div className="columns-2 gap-8">
              {areas.groups.map((group) => (
                <section key={dutyAreaKey(group)} className="mb-3 break-inside-avoid">
                  {areas.showHeaders && (
                    <h2 className="mb-1 border-b border-line pb-0.5 text-[11pt] font-bold text-ink-strong">
                      {dutyAreaHeading(group, t)}
                    </h2>
                  )}
                  <ul>
                    {group.items.map((row) => (
                      <li key={row.dutyType.id} className="flex gap-2 py-0.5 break-inside-avoid">
                        <span className="w-10 shrink-0 font-bold text-ink-strong">{row.dutyType.code}</span>
                        <span className="min-w-0">
                          <span className="block font-semibold text-ink-strong">{row.dutyType.name}</span>
                          <span className="block">
                            {row.assignees.length === 0
                              ? t("duties.currentRound.noAssignees")
                              : f.list(row.assignees.map(name))}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )
        ) : studentModel.rows.length === 0 ? (
          <p className="text-mute">{t("duties.filters.noMatch")}</p>
        ) : (
          <div className="columns-3 gap-6 text-[9pt]">
            {studentModel.sections.map((section) => (
              <section key={section.group?.id ?? "none"} className="mb-2">
                {studentModel.sections.some((s) => s.group !== null) && (
                  <h2 className="mb-0.5 border-b border-line pb-0.5 font-bold text-ink-strong break-after-avoid">
                    {section.group?.name ?? t("students.groups.noGroup")}
                  </h2>
                )}
                <ul>
                  {section.rows.map((row) => (
                    <li key={row.student.id} className="flex justify-between gap-2 break-inside-avoid">
                      <span className="min-w-0">{name(row.student)}</span>
                      <span className="shrink-0 font-bold text-ink-strong">
                        {row.isEmpty ? "-" : row.duties.map((d) => d.code).join(", ")}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      {legend.length > 0 && (
        <footer data-print-legend className="mt-3 border-t border-line-strong pt-2 text-[9pt] break-inside-avoid">
          <h2 className="mb-1 font-bold text-ink-strong">{t("duties.printSheet.legend")}</h2>
          <ul className="flex flex-wrap gap-x-4 gap-y-0.5">
            {legend.map((type) => (
              <li key={type.id} className={type.retiredAt ? "line-through" : undefined}>
                <span className="font-bold text-ink-strong">{type.code}</span>
                <span className="ms-1">{type.name}</span>
              </li>
            ))}
          </ul>
        </footer>
      )}
    </div>
  );
}

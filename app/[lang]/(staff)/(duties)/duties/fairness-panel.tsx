"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, RotateCcw } from "lucide-react";
import { Badge, Dot, Empty, btn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import type { FairnessWindow } from "@/modules/duties/plans-model";
import {
  nextFairnessSort,
  type FairnessHeatTier,
  type FairnessSort,
  type FairnessSortTarget,
  type FairnessTallyModel,
} from "@/modules/duties/workspace-model";
import { useFocusTooltip } from "./focus-tooltip";

const WINDOW_OPTIONS: readonly {
  value: FairnessWindow;
  labelKey:
    | "duties.fairness.windowLast10"
    | "duties.fairness.windowLast20"
    | "duties.fairness.windowAll";
}[] = [
  { value: "last10", labelKey: "duties.fairness.windowLast10" },
  { value: "last20", labelKey: "duties.fairness.windowLast20" },
  { value: "all", labelKey: "duties.fairness.windowAll" },
];

const HEAT_CLASSES: Record<Exclude<FairnessHeatTier, "neutral">, string> = {
  0: "duty-heat-0 font-bold",
  1: "duty-heat-1 font-semibold",
  2: "duty-heat-2 font-semibold",
  3: "duty-heat-3 font-semibold",
  4: "duty-heat-4 font-bold",
};

function ariaSortFor(
  sort: FairnessSort,
  dutyTypeId: FairnessSortTarget,
): "ascending" | "descending" | "none" {
  if (!sort || sort.dutyTypeId !== dutyTypeId) return "none";
  return sort.direction === "asc" ? "ascending" : "descending";
}

/**
 * Reusable Fairness Tally heatmap panel for `/duties` (#151) and `/duties/draft` (#152):
 * - Per-panel round window selector (Last 10 / Last 20 / All, default Last 10)
 * - Sticky left Student column + horizontally scrollable active Duty short-code columns with
 *   full-name tooltips + neutral rightmost Total column
 * - Independent per-column green -> yellow -> red shading across visible active Students
 *   (neutral when tied, inactive, or zero visible active Students)
 * - Clickable Duty column headers sorting fewest -> most -> most -> fewest -> alphabetical
 */
export function FairnessPanel({
  tally,
  window: fairnessWindow,
  onWindowChange,
  sort,
  onSortChange,
  highlightedDutyTypeId = null,
  compact = false,
}: {
  tally: FairnessTallyModel;
  window: FairnessWindow;
  onWindowChange: (next: FairnessWindow) => void;
  sort: FairnessSort;
  onSortChange: (next: FairnessSort) => void;
  highlightedDutyTypeId?: number | null;
  compact?: boolean;
}) {
  const { t, f } = useI18n();
  const { showFocusTip, clearFocusTip, tooltip: focusTooltip } = useFocusTooltip();

  const handleSortClick = (dutyTypeId: FairnessSortTarget) => {
    onSortChange(nextFairnessSort(sort, dutyTypeId));
  };

  if (tally.columns.length === 0) {
    return <Empty>{t("duties.active.noActiveTypes")}</Empty>;
  }

  const roundsCaption = tally.includesDraft
    ? t("duties.fairness.roundsIncludedWithDraft", { count: tally.includedPublishedRounds })
    : t("duties.fairness.roundsIncluded", { count: tally.includedPublishedRounds });

  const areaStartIndices = new Set(
    tally.showAreaHeaders ? tally.areaGroups.slice(1).map((g) => g.startIndex) : [],
  );
  const headed = tally.sections.some((s) => s.group !== null);

  return (
    <div className="flex min-h-0 flex-col gap-3">
      {/* Window selector + round count summary */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label={t("duties.fairness.windowLabel")}
          className="inline-flex items-center rounded-full bg-sunken p-0.5"
        >
          {WINDOW_OPTIONS.map((opt) => {
            const active = fairnessWindow === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => onWindowChange(opt.value)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-surface text-ink-strong shadow-[var(--shadow-card)]"
                    : "text-mute hover:text-ink"
                }`}
              >
                {t(opt.labelKey)}
              </button>
            );
          })}
        </div>

        <span className="text-xs font-semibold text-mute">{roundsCaption}</span>
      </div>

      {/* Heat scale legend + sort hint / reset */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs text-faint">
        <div className="flex items-center gap-1.5">
          <span>{t("duties.fairness.legendLow")}</span>
          <span className="inline-flex items-center gap-0.5" aria-hidden>
            <span className="duty-heat-0 inline-block size-3 rounded-sm" />
            <span className="duty-heat-1 inline-block size-3 rounded-sm" />
            <span className="duty-heat-2 inline-block size-3 rounded-sm" />
            <span className="duty-heat-3 inline-block size-3 rounded-sm" />
            <span className="duty-heat-4 inline-block size-3 rounded-sm" />
          </span>
          <span>{t("duties.fairness.legendHigh")}</span>
        </div>

        <div className="flex items-center gap-2">
          {!compact && <span>{t("duties.fairness.sortHint")}</span>}
          {sort !== null && (
            <button
              type="button"
              onClick={() => onSortChange(null)}
              className={`${btn.ghost} !px-2 !py-0.5 !text-xs`}
            >
              <RotateCcw className="size-3" aria-hidden />
              <span>{t("duties.fairness.resetSort")}</span>
            </button>
          )}
        </div>
      </div>

      {tally.activeStudentCount === 0 && tally.rows.length === 0 ? (
        <Empty>{t("duties.student.noStudents")}</Empty>
      ) : tally.rows.length === 0 ? (
        <Empty>{t("duties.filters.noMatch")}</Empty>
      ) : (
        <div
          onScroll={clearFocusTip}
          className="overflow-x-auto overscroll-x-contain rounded-2xl border border-line bg-surface"
        >
          <table className="w-full border-collapse text-sm">
            <thead>
              {tally.showAreaHeaders && (
                <tr className="border-b border-line/70">
                  <th
                    aria-hidden="true"
                    className={`sticky start-0 z-20 border-e border-line bg-surface ${
                      compact
                        ? "min-w-[9rem] max-w-[10.5rem]"
                        : "min-w-[10rem] max-w-[12rem] sm:min-w-[12.5rem] sm:max-w-[14rem]"
                    }`}
                  />
                  {tally.areaGroups.map((group, idx) => (
                    <th
                      key={group.areaId}
                      scope="colgroup"
                      colSpan={group.colSpan}
                      title={group.areaName}
                      className={`max-w-[12rem] truncate bg-sunken/35 px-2 py-1 text-center text-[0.6875rem] font-bold text-mute ${
                        idx > 0 ? "border-s border-line" : ""
                      }`}
                    >
                      {group.areaName}
                    </th>
                  ))}
                  <th
                    aria-hidden="true"
                    className="border-s border-line bg-sunken/45"
                  />
                </tr>
              )}
              <tr className="border-b border-line">
                <th
                  scope="col"
                  className={`sticky start-0 z-20 border-e border-line bg-surface px-3 py-2 text-start text-xs font-bold text-mute ${
                    compact
                      ? "min-w-[9rem] max-w-[10.5rem]"
                      : "min-w-[10rem] max-w-[12rem] sm:min-w-[12.5rem] sm:max-w-[14rem]"
                  }`}
                >
                  {t("duties.matrix.studentColumn")}
                </th>

                {tally.columns.map((col, colIndex) => {
                  const ariaSort = ariaSortFor(sort, col.dutyType.id);
                  const isSorted = ariaSort !== "none";
                  const isHighlighted = highlightedDutyTypeId === col.dutyType.id;
                  const tipText = `${col.dutyType.code} · ${col.dutyType.name}`;
                  const areaDivider = areaStartIndices.has(colIndex) ? "border-s border-line" : "";

                  return (
                    <th
                      key={col.dutyType.id}
                      scope="col"
                      aria-sort={ariaSort}
                      className={`min-w-[3rem] px-1 py-1.5 text-center align-bottom ${areaDivider} ${
                        isHighlighted
                          ? "bg-pine-subtle text-pine"
                          : isSorted
                            ? "bg-sunken/70 text-ink-strong"
                            : "bg-surface text-mute"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSortClick(col.dutyType.id)}
                        onFocus={(e) => showFocusTip(e.currentTarget, tipText)}
                        onBlur={clearFocusTip}
                        title={tipText}
                        aria-label={t("duties.fairness.sortByDuty", {
                          name: col.dutyType.name,
                          code: col.dutyType.code,
                        })}
                        className="group inline-flex w-full cursor-pointer items-center justify-center gap-0.5 rounded-lg px-1.5 py-1 text-xs font-bold transition-colors hover:bg-surface-hover"
                      >
                        <span>{col.dutyType.code}</span>
                        {ariaSort === "ascending" ? (
                          <ArrowUp className="size-3 shrink-0 text-pine" aria-hidden />
                        ) : ariaSort === "descending" ? (
                          <ArrowDown className="size-3 shrink-0 text-pine" aria-hidden />
                        ) : (
                          <ArrowUpDown
                            className="size-3 shrink-0 text-faint opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                            aria-hidden
                          />
                        )}
                      </button>
                    </th>
                  );
                })}

                <th
                  scope="col"
                  className="min-w-[3.5rem] border-s border-line bg-sunken/45 px-2 py-2 text-center align-bottom text-xs font-bold text-mute"
                >
                  {t("duties.fairness.totalColumn")}
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-line">
              {tally.sections.flatMap((section) => [
                headed && (
                  <tr key={`section-${section.group?.id ?? "none"}`} className="bg-ground">
                    <th
                      scope="colgroup"
                      colSpan={tally.columns.length + 2}
                      className="px-3 pt-2.5 pb-1 text-start text-xs font-bold text-mute"
                    >
                      <span className="sticky start-3 inline-flex max-w-[calc(100vw-4rem)] items-center gap-1.5">
                        {section.group && <Dot color={section.group.color} />}
                        <span className="truncate">
                          {section.group?.name ?? t("students.groups.noGroup")}
                        </span>
                        <span className="font-normal text-faint">{f.number(section.rows.length)}</span>
                      </span>
                    </th>
                  </tr>
                ),
                ...section.rows.map((row) => {
                  const studentFullName = t("common.fullName", {
                    first: row.student.firstName,
                    last: row.student.lastName,
                  });
                  const stickyBg = row.isFlaggedInactive ? "bg-danger-soft" : "bg-surface";

                  return (
                    <tr
                      key={row.student.id}
                      className={
                        row.isFlaggedInactive
                          ? "bg-danger-soft/35"
                          : "hover:bg-surface-hover/50"
                      }
                    >
                      <th
                        scope="row"
                        title={
                          row.isFlaggedInactive
                            ? t("duties.matrix.inactiveOnActiveHint")
                            : studentFullName
                        }
                        className={`sticky start-0 z-10 border-e border-line px-3 py-1.5 text-start font-normal ${
                          compact
                            ? "min-w-[9rem] max-w-[10.5rem]"
                            : "min-w-[10rem] max-w-[12rem] sm:min-w-[12.5rem] sm:max-w-[14rem]"
                        } ${stickyBg}`}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={`truncate text-xs sm:text-sm ${
                              row.isFlaggedInactive
                                ? "font-semibold text-danger"
                                : row.student.isActive
                                  ? "font-medium text-ink"
                                  : "font-medium text-mute"
                            }`}
                          >
                            {studentFullName}
                          </span>
                          {!row.student.isActive && (
                            <Badge tone={row.isFlaggedInactive ? "danger" : "neutral"}>
                              {t("duties.badges.inactive")}
                            </Badge>
                          )}
                        </span>
                      </th>

                      {row.cells.map((cell, colIndex) => {
                        const col = tally.columns[colIndex];
                        const countText = f.number(cell.count);
                        const cellLabel = t("duties.fairness.cellLabel", {
                          student: studentFullName,
                          duty: col.dutyType.name,
                          count: countText,
                        });
                        const cellToneClass =
                          cell.heatTier === "neutral"
                            ? !row.student.isActive || cell.count === 0
                              ? "text-faint"
                              : "font-semibold text-ink"
                            : HEAT_CLASSES[cell.heatTier];

                        const dividerClass = areaStartIndices.has(colIndex)
                          ? "border-s border-line"
                          : "border-s border-line/50";

                        return (
                          <td
                            key={cell.dutyTypeId}
                            title={cellLabel}
                            aria-label={cellLabel}
                            className={`${dividerClass} px-2 py-1.5 text-center text-xs tabular-nums ${cellToneClass}`}
                          >
                            {countText}
                          </td>
                        );
                      })}

                      <td className="border-s border-line bg-sunken/35 px-2.5 py-1.5 text-center text-xs font-bold text-ink-strong tabular-nums">
                        {f.number(row.total)}
                      </td>
                    </tr>
                  );
                }),
              ])}
            </tbody>
          </table>
        </div>
      )}

      {focusTooltip}
    </div>
  );
}

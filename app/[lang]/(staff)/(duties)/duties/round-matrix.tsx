"use client";

import { useLayoutEffect, useRef } from "react";
import { History } from "lucide-react";
import { Badge, Card, Dot, Empty } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import {
  DEFAULT_RECENT_ROUNDS,
  cellMatchesHighlight,
  type RoundMatrixCell,
  type RoundMatrixColumn,
  type RoundMatrixModel,
  type RoundMatrixRow,
  type RoundWindow,
} from "@/modules/duties/workspace-model";
import { useCellTips } from "@/components/cell-tips";
import { ScrollArea } from "@/components/ui/scroll-area";

/**
 * Reusable spreadsheet-familiar Round Matrix (used on `/duties` in #149–#151 and `/duties/draft`
 * in #152):
 * - Numbered active Student rows (`1, 2, …`) with sticky start column on mobile/narrow viewports
 * - Chronological published round columns (`#1, #2, …` oldest -> newest), auto-scrolled to the
 *   rightmost active/draft column on mount
 * - Optional `onSelectRound` callback so #150 can open any clicked round in Current Round readout
 * - Optional `renderDraftCell` slot so #152 can mount the inline draft cell picker in the rightmost
 *   Draft column
 * - Cross-highlight support matching any cell containing `highlightedDutyTypeId`
 */
export function RoundMatrix({
  matrix,
  highlightedDutyTypeId,
  window: roundWindow,
  onWindowChange,
  onSelectRound,
  renderDraftCell,
  draftLabel,
  emptyMessage,
}: {
  matrix: RoundMatrixModel;
  highlightedDutyTypeId: number | null;
  window: RoundWindow;
  onWindowChange: (next: RoundWindow) => void;
  onSelectRound?: (column: RoundMatrixColumn) => void;
  renderDraftCell?: (row: RoundMatrixRow, cell: RoundMatrixCell, rowIndex: number) => React.ReactNode;
  /** Heading of the editable (`draft`) column; "Draft" unless another editor (a past round) owns it. */
  draftLabel?: string;
  emptyMessage?: string;
}) {
  const { t, f } = useI18n();
  const draftHeading = draftLabel ?? t("duties.badges.draft");
  const scrollRef = useRef<HTMLDivElement>(null);
  const { tipHandlers, clearTips, tooltip: cellTooltip } = useCellTips();

  // Auto-scroll horizontally to the rightmost (active/draft) column on mount so mobile users land
  // immediately on today's active round or open draft. A layout effect, so it happens before the
  // first paint: an effect would show the oldest rounds for a frame and then jump.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const isRtl = getComputedStyle(el).direction === "rtl";
    el.scrollLeft = isRtl ? -el.scrollWidth : el.scrollWidth;
  }, [matrix.columns.length]);

  const formatCellTooltip = (cell: RoundMatrixCell): string => {
    if (cell.isEmpty) return t("duties.matrix.unassignedCell");
    return cell.duties
      .map((d) => (d.isRetired ? t("duties.matrix.retiredTooltip", { name: d.name }) : d.name))
      .join(", ");
  };

  const formatHeaderTooltip = (col: RoundMatrixColumn): string => {
    if (col.kind === "draft") {
      return col.customTitle || draftHeading;
    }
    if (col.kind === "planned") {
      const planned = t("duties.planned.label", { time: col.publishedAt ? f.dateTime(col.publishedAt) : "" });
      return col.customTitle ? `${col.customTitle} · ${planned}` : planned;
    }
    const base = col.fullTitle;
    return col.kind === "active" ? t("duties.matrix.activeRoundLabel", { title: base }) : base;
  };

  // Group headings when any listed Student belongs to a Group, as in Roll calls.
  const headed = matrix.sections.some((s) => s.group);

  const canToggleRounds = matrix.totalPublishedRounds > DEFAULT_RECENT_ROUNDS;

  if (matrix.activeStudentCount === 0 && matrix.rows.length === 0) {
    return (
      <Card>
        <Empty>{emptyMessage ?? t("duties.student.noStudents")}</Empty>
      </Card>
    );
  }

  return (
    <Card className="p-0 overflow-hidden">
      {/* Compact top caption bar with round window indicator & expand/collapse toggle */}
      {matrix.totalPublishedRounds > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-mute">
            <History className="size-3.5 shrink-0 text-faint" aria-hidden />
            <span>
              {matrix.hiddenRoundCount > 0
                ? t("duties.matrix.showingRecent", {
                    visible: matrix.visiblePublishedRounds,
                    total: matrix.totalPublishedRounds,
                  })
                : t("duties.matrix.showingAll", { count: matrix.totalPublishedRounds })}
            </span>
          </div>

          {canToggleRounds && (
            <Button
              onClick={() => onWindowChange(roundWindow === "recent" ? "all" : "recent")}
              variant="ghost" className="!py-1 !text-xs"
            >
              {roundWindow === "recent"
                ? t("duties.matrix.showAllRounds")
                : t("duties.matrix.showRecentRounds", { count: DEFAULT_RECENT_ROUNDS })}
            </Button>
          )}
        </div>
      )}

      {matrix.rows.length === 0 ? (
        <div className="p-4">
          <Empty>{emptyMessage ?? t("duties.filters.noMatch")}</Empty>
        </div>
      ) : (
        <ScrollArea axis="horizontal" viewportRef={scrollRef} onScroll={clearTips}>
          <table {...tipHandlers} className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-line">
                <th
                  scope="col"
                  className="sticky start-0 z-20 min-w-[10.5rem] max-w-[11.5rem] border-e border-line bg-surface px-3 py-2 text-start text-xs font-bold text-mute sm:min-w-[14rem] sm:max-w-[16rem]"
                >
                  <span className="inline-grid w-full grid-cols-[1.6rem_minmax(0,1fr)] items-center gap-1.5">
                    <span className="text-faint">{t("duties.matrix.numberColumn")}</span>
                    <span>{t("duties.matrix.studentColumn")}</span>
                  </span>
                </th>

                {matrix.columns.map((col) => {
                  const isActive = col.kind === "active";
                  const isDraft = col.kind === "draft";
                  const isPlanned = col.kind === "planned";
                  const headerTip = formatHeaderTooltip(col);
                  const canClick = Boolean(onSelectRound && !isDraft && !isPlanned);

                  return (
                    <th
                      key={col.key}
                      scope="col"
                      className={`min-w-[4.25rem] px-2 py-2 text-center align-bottom ${
                        isActive
                          ? "border-x border-line bg-pine-subtle text-pine"
                          : isDraft
                            ? "border-s border-line bg-info-soft/50 text-info"
                            : isPlanned
                              ? "border-s border-dashed border-info-border bg-info-soft/25 text-info"
                              : "bg-surface text-mute"
                      }`}
                    >
                      {canClick ? (
                        <Button
                          onClick={() => onSelectRound?.(col)}
                          data-tip={headerTip}
                          aria-label={t("duties.matrix.inspectRound", { title: col.fullTitle })}
                          className="inline-flex w-full cursor-pointer flex-col items-center rounded-lg px-1 py-0.5 transition-colors hover:bg-surface-hover/80"
                        >
                          <span className="text-xs font-bold leading-tight">{col.roundLabel}</span>
                          {col.shortDate && (
                            <span className="text-[0.6875rem] font-normal leading-tight text-mute">
                              {col.shortDate}
                            </span>
                          )}
                        </Button>
                      ) : (
                        <div
                          tabIndex={0}
                          data-tip={headerTip}
                          aria-label={headerTip}
                          className="inline-flex w-full flex-col items-center rounded-lg px-1 py-0.5"
                        >
                          <span className="text-xs font-bold leading-tight">
                            {isDraft ? draftHeading : isPlanned ? t("duties.planned.column") : col.roundLabel}
                          </span>
                          {isDraft ? (
                            col.customTitle ? (
                              <span className="max-w-[5rem] truncate text-[0.6875rem] font-normal leading-tight text-mute">
                                {col.customTitle}
                              </span>
                            ) : null
                          ) : (
                            col.shortDate && (
                              <span className="text-[0.6875rem] font-normal leading-tight text-mute">
                                {col.shortDate}
                              </span>
                            )
                          )}
                        </div>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-line">
              {matrix.sections.flatMap((section) => [
                headed && (
                  <tr key={`section-${section.group?.id ?? "none"}`} className="bg-ground">
                    <th
                      scope="colgroup"
                      colSpan={matrix.columns.length + 1}
                      className="px-3 pb-1.5 pt-3 text-start text-xs font-bold text-mute"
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
                  const rowIndex = row.rowNumber - 1;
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
                          ? "bg-danger-soft/45"
                          : "hover:bg-surface-hover/70"
                      }
                    >
                      <th
                        scope="row"
                        data-tip={
                          row.isFlaggedInactive
                            ? t("duties.matrix.inactiveOnActiveHint")
                            : studentFullName
                        }
                        className={`sticky start-0 z-10 min-w-[10.5rem] max-w-[11.5rem] border-e border-line px-3 py-2 text-start font-normal sm:min-w-[14rem] sm:max-w-[16rem] ${stickyBg}`}
                      >
                        <span className="inline-grid w-full grid-cols-[1.6rem_minmax(0,1fr)] items-center gap-1.5">
                          <span className="text-xs text-faint">{f.number(row.rowNumber)}</span>
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span
                              className={`truncate text-sm ${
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
                        </span>
                      </th>

                      {matrix.columns.map((col, colIndex) => {
                        const cell = row.cells[colIndex];
                        const isActive = col.kind === "active";
                        const isDraft = col.kind === "draft";

                        if (isDraft && renderDraftCell) {
                          return (
                            <td
                              key={col.key}
                              className="border-s border-line bg-info-soft/25 px-1.5 py-1 text-center align-middle"
                            >
                              {renderDraftCell(row, cell, rowIndex)}
                            </td>
                          );
                        }

                        const isMatched = cellMatchesHighlight(cell, highlightedDutyTypeId);
                        const isDimmed = highlightedDutyTypeId !== null && !isMatched;
                        const tooltip = formatCellTooltip(cell);

                        return (
                          <td
                            key={col.key}
                            className={`px-2 py-2 text-center align-middle transition-opacity ${
                              isMatched
                                ? "bg-pine-soft font-bold text-pine"
                                : isActive
                                  ? "border-x border-line bg-pine-subtle/70"
                                  : isDraft
                                    ? "border-s border-line bg-info-soft/25"
                                    : col.kind === "planned"
                                      ? "border-s border-dashed border-info-border bg-info-soft/10"
                                      : ""
                            } ${isDimmed ? "opacity-40" : ""}`}
                          >
                            {cell.isEmpty ? (
                              <span
                                aria-label={t("duties.matrix.unassignedCell")}
                                className="text-xs text-faint"
                              >
                                -
                              </span>
                            ) : (
                              <span
                                tabIndex={0}
                                data-tip={tooltip}
                                aria-label={tooltip}
                                className="inline-flex flex-wrap items-center justify-center gap-x-1 rounded px-1 py-0.5 text-xs leading-tight whitespace-nowrap"
                              >
                                {cell.duties.map((duty, dutyIdx) => (
                                  <span key={duty.dutyTypeId} className="inline-flex items-center">
                                    <span
                                      className={
                                        duty.isRetired
                                          ? "font-medium text-faint line-through decoration-faint/60"
                                          : isMatched
                                            ? "font-bold text-pine"
                                            : isActive
                                              ? "font-bold text-ink-strong"
                                              : "font-semibold text-ink"
                                      }
                                    >
                                      {duty.code}
                                    </span>
                                    {/* The comma hugs its code; the gap comes after it. */}
                                    {dutyIdx < cell.duties.length - 1 && (
                                      <span className="text-faint" aria-hidden>
                                        ,
                                      </span>
                                    )}
                                  </span>
                                ))}
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                  }),
              ])}
            </tbody>
          </table>
        </ScrollArea>
      )}

      {cellTooltip}
    </Card>
  );
}

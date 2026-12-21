"use client";

import Link from "next/link";
import { Plus, Settings, X } from "lucide-react";
import { Badge, Empty, btn } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { useI18n } from "@/lib/i18n/client";
import { DutyCode } from "@/modules/duties/duty-code";
import { groupByDutyArea } from "@/modules/duties/duty-order";
import type { CoverageSummary } from "@/modules/duties/workspace-model";
import { Tip } from "@/components/ui/tooltip";
import { DUTY_TYPES_HREF } from "@/modules/duties/links";

/**
 * Reusable Coverage (`Verteilung`) panel showing live active-Student counts per active Duty type
 * in canonical order (flagging `0` as unassigned, omitting retired types and target headcounts).
 * Clicking any Duty row toggles cross-highlighting across the Round Matrix.
 *
 * Rendered inside `DutiesDrawer` on `/duties` (#149) and reused inline beside the matrix on
 * `/duties/draft` (#152). With `addFair` (the draft) each row has a **+** that adds the fairest
 * Student to that Duty; `disabledHint` disables it and says why.
 */
export function CoveragePanel({
  coverage,
  highlightedDutyTypeId,
  onToggleHighlight,
  onClearHighlight,
  compact = false,
  showSettingsLink = true,
  addFair,
}: {
  coverage: CoverageSummary;
  highlightedDutyTypeId: number | null;
  onToggleHighlight: (dutyTypeId: number) => void;
  onClearHighlight?: () => void;
  compact?: boolean;
  showSettingsLink?: boolean;
  addFair?: { onAdd: (dutyTypeId: number) => void; disabled?: boolean; disabledHint: string | null };
}) {
  const { t, f } = useI18n();

  if (coverage.rows.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <Empty>{t("duties.active.noActiveTypes")}</Empty>
        {showSettingsLink && (
          <div>
            <Link href={DUTY_TYPES_HREF} className={btn.secondary}>
              <Settings aria-hidden />
              {t("duties.active.openSettings")}
            </Link>
          </div>
        )}
      </div>
    );
  }

  const highlightedRow =
    highlightedDutyTypeId === null
      ? null
      : (coverage.rows.find((row) => row.dutyType.id === highlightedDutyTypeId) ?? null);

  const grouped = groupByDutyArea(coverage.rows, (row) => row.dutyType);

  const renderAddFair = (dutyType: CoverageSummary["rows"][number]["dutyType"]) => {
    const label = t("duties.coverage.addFair", { duty: dutyType.name });
    const hint = addFair?.disabledHint ?? null;
    const disabled = hint !== null || addFair?.disabled === true;
    return (
      <Tip label={hint ?? label} describe={hint !== null}>
        <Button
          aria-label={label}
          disabled={disabled}
          focusableWhenDisabled
          onClick={() => addFair?.onAdd(dutyType.id)}
          className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-mute hover:bg-surface-hover hover:text-ink aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent"
        >
          <Plus className="size-4" aria-hidden />
        </Button>
      </Tip>
    );
  };

  const renderRows = (rows: typeof coverage.rows) => (
    <ul className="flex flex-col divide-y divide-line">
      {rows.map((row) => {
        const isHighlighted = highlightedDutyTypeId === row.dutyType.id;
        return (
          <li key={row.dutyType.id} className="flex items-center gap-1 py-1 first:pt-0 last:pb-0">
            <Toggle
              pressed={isHighlighted}
              onPressedChange={() => onToggleHighlight(row.dutyType.id)}
              className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 ${
                compact ? "py-1.5" : "py-2"
              } text-start transition-colors ${
                isHighlighted
                  ? "bg-pine-soft text-pine"
                  : "hover:bg-surface-hover"
              }`}
            >
              <DutyCode
                code={row.dutyType.code}
                tone={isHighlighted ? "selected" : row.isUnassigned ? "unassigned" : "default"}
              />

              <span
                className={`min-w-0 flex-1 truncate text-sm ${
                  isHighlighted ? "font-bold text-pine" : "font-medium text-ink"
                }`}
              >
                {row.dutyType.name}
              </span>

              <span className="flex shrink-0 items-center gap-1.5">
                {row.inactiveCount > 0 && (
                  <Badge tone="danger">
                    {t("duties.coverage.inactiveNote", { count: row.inactiveCount })}
                  </Badge>
                )}
                <span
                  className={`inline-flex min-w-7 items-center justify-center rounded-full px-2 py-0.5 text-xs font-bold ${
                    row.isUnassigned
                      ? "bg-warn-soft text-warn"
                      : isHighlighted
                        ? "bg-pine/15 text-pine"
                        : "bg-sunken text-ink"
                  }`}
                  aria-label={t("duties.coverage.assignedCount", { count: row.activeCount })}
                >
                  {f.number(row.activeCount)}
                </span>
              </span>
            </Toggle>
            {addFair && renderAddFair(row.dutyType)}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-mute">
          {t("duties.coverage.summary", {
            covered: coverage.coveredCount,
            total: coverage.totalDutyTypes,
          })}
        </p>
        {coverage.unassignedCount > 0 && (
          <Badge tone="warn">
            {t("duties.coverage.unassignedBadge", { count: coverage.unassignedCount })}
          </Badge>
        )}
      </div>

      {!compact && <p className="text-xs text-faint">{t("duties.coverage.hint")}</p>}

      {highlightedRow && onClearHighlight && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-pine-soft px-3 py-1.5 text-xs font-semibold text-pine">
          <span className="truncate">
            {t("duties.matrix.highlightedBanner", {
              code: highlightedRow.dutyType.code,
              name: highlightedRow.dutyType.name,
            })}
          </span>
          <Tip label={t("duties.matrix.clearHighlight")}>
            <Button
              onClick={onClearHighlight}
              aria-label={t("duties.matrix.clearHighlight")}
              className="inline-flex shrink-0 cursor-pointer items-center rounded-full p-0.5 text-pine hover:bg-pine-soft-hover"
            >
              <X className="size-3.5" aria-hidden />
            </Button>
          </Tip>
        </div>
      )}

      {grouped.showHeaders ? (
        <div className="flex flex-col gap-3">
          {grouped.groups.map((group) => (
            <section key={group.areaId} className="flex flex-col gap-1">
              <h4 className="px-1 text-xs font-bold text-mute">{group.areaName}</h4>
              {renderRows(group.items)}
            </section>
          ))}
        </div>
      ) : (
        renderRows(coverage.rows)
      )}
    </div>
  );
}

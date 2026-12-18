"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { ArrowDownUp, CalendarDays, List, SlidersHorizontal, Table2, X } from "lucide-react";
import { cycleLabel, type Cycle } from "@/lib/cycles";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { PeriodFilters } from "@/modules/attendance/components/period-filters";
import {
  QUICK_PERIODS,
  activeReportFilters,
  currentCyclePeriod,
  matchingQuickPeriod,
  quickPeriod,
  reportHref,
  type QuickPeriod,
  type ReportFilterPill,
  type ReportFilterState,
} from "@/modules/attendance/report-period";
import { usePageAction } from "@/components/page-actions";
import { Dialog } from "@/components/ui/dialog";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { btn, Dot } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Toggle } from "@/components/ui/toggle";
import { Tip } from "@/components/ui/tooltip";

const QUICK_LABELS = {
  today: "attendance.report.quickToday",
  yesterday: "attendance.report.quickYesterday",
  thisWeek: "attendance.report.quickThisWeek",
  lastWeek: "attendance.report.quickLastWeek",
  thisMonth: "attendance.report.quickThisMonth",
} as const satisfies Record<QuickPeriod, string>;

/** A text segment of the sort and view controls. */
const segment = "px-3 text-xs font-semibold data-checked:text-ink-strong";

type Title = { id: number; name: string; retiredAt: string | null };
type Group = { id: number; publicId: string; name: string; color?: string | null; kind: GroupKind };

/**
 * The report's filters: a "Filters & sort" `button` opening a dialog with the period (start days,
 * facility time), the Roll call title, the Group or Club, the sort (name or Attendance rate) and
 * the layout view (spreadsheet matrix or summary), and the `pills`: every setting that differs from
 * its default, whose cross puts that setting back (null when all are at their defaults). The two
 * are placed apart by the caller. Below `md` the button hides and the same dialog opens from a
 * "Filters & sort" page action. Each change goes to the URL, which the page reads.
 */
export function useReportFilters({
  period,
  nowIso,
  titleId,
  groupPublicId,
  sort,
  view,
  cycles,
  titles,
  groups,
  onBeforeNavigate,
}: ReportFilterState & {
  /** Server render instant (ISO string) so SSR and client hydration match across midnight. */
  nowIso: string;
  /** Facility Cycles, newest first. */
  cycles: readonly Cycle[];
  /** Every Roll call title, retired ones included (old Roll calls keep them). */
  titles: readonly Title[];
  groups: readonly Group[];
  /** Optional guard called before pushing a filter/view navigation; returning false cancels it. */
  onBeforeNavigate?: (href: string) => boolean;
}): { button: React.ReactNode; pills: React.ReactNode } {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [resetKey, setResetKey] = useState(0);
  const [open, setOpen] = useState(false);
  const current: ReportFilterState = { period, titleId, groupPublicId, sort, view };
  const pills = activeReportFilters(current, { now: new Date(nowIso), cycles });

  const navigate = (href: string) => {
    if (href === reportHref(current)) return;
    if (onBeforeNavigate && !onBeforeNavigate(href)) {
      // The guard asks first in its own dialog; masked day fields snap back meanwhile.
      setOpen(false);
      setResetKey((k) => k + 1);
      return;
    }
    start(() => router.push(href));
  };
  const go = (next: Partial<ReportFilterState>) => navigate(reportHref({ ...current, ...next }));
  // On a phone the button is a page action ("Filters & sort"), the last one; the dialog is the same.
  usePageAction({ key: "filter", label: t("attendance.report.filters"), icon: <SlidersHorizontal />, order: 2, run: () => setOpen(true) });

  const button = (
    <>
      <Tip label={t("attendance.report.filters")} describe>
        <Button
          variant="secondary"
          aria-haspopup="dialog"
          aria-busy={pending}
          onClick={() => setOpen(true)}
          className={`max-md:hidden ${pills.length > 0 ? "!text-pine" : ""}`}
        >
          <SlidersHorizontal aria-hidden />
          <span className="sr-only sm:not-sr-only">{t("attendance.report.filters")}</span>
          {pills.length > 0 && (
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-pine text-[0.6875rem] font-bold text-on-pine tabular-nums">
              {pills.length}
            </span>
          )}
        </Button>
      </Tip>
      {open && (
        <Dialog title={t("attendance.report.filters")} onClose={() => setOpen(false)} swipeToClose>
          <FilterFields
            current={current}
            nowIso={nowIso}
            resetKey={resetKey}
            cycles={cycles}
            titles={titles}
            groups={groups}
            go={go}
          />
          <div className="flex justify-end">
            <Button variant="primary" data-autofocus onClick={() => setOpen(false)}>
              {t("common.done")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );

  return {
    button,
    pills:
      pills.length === 0 ? null : (
        <div className="flex flex-wrap items-center gap-2" aria-busy={pending}>
          {pills.map((pill) => (
            <FilterPill key={pill.kind} pill={pill} cycles={cycles} titles={titles} groups={groups} onRemove={navigate} />
          ))}
        </div>
      ),
  };
}

/** One active setting as a pill: what it is, and a cross that puts it back to its default. */
function FilterPill({
  pill,
  cycles,
  titles,
  groups,
  onRemove,
}: {
  pill: ReportFilterPill;
  cycles: readonly Cycle[];
  titles: readonly Title[];
  groups: readonly Group[];
  onRemove: (href: string) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;

  let icon: React.ReactNode = null;
  let text: string;
  switch (pill.kind) {
    case "period": {
      const cycle = pill.cycleId === null ? undefined : cycles.find((c) => c.id === pill.cycleId);
      icon = <CalendarDays aria-hidden className="size-3.5 shrink-0" />;
      text = cycle
        ? cycleLabel(i18n, cycle)
        : pill.quick
          ? t(QUICK_LABELS[pill.quick])
          : cycleLabel(i18n, { firstDay: pill.period.from, lastDay: pill.period.to });
      break;
    }
    case "title": {
      const title = titles.find((item) => item.id === pill.titleId);
      text = !title ? "" : title.retiredAt ? t("attendance.report.retiredTitle", { name: title.name }) : title.name;
      break;
    }
    case "group": {
      const group = groups.find((g) => g.publicId === pill.groupPublicId);
      icon = <Dot color={group?.color} />;
      text = group?.name ?? "";
      break;
    }
    case "sort":
      icon = <ArrowDownUp aria-hidden className="size-3.5 shrink-0" />;
      text = t("attendance.report.exportFilterSort", { sort: t("attendance.report.sortRate") });
      break;
    case "view":
      icon = <List aria-hidden className="size-3.5 shrink-0" />;
      text = t("attendance.report.viewSummary");
      break;
  }

  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full bg-pine-soft py-1 ps-2.5 pe-1 text-xs font-semibold text-pine">
      {icon}
      <span className="truncate">{text}</span>
      <Tip label={t("attendance.report.removeFilter", { name: text })}>
        <Button
          onClick={() => onRemove(pill.removeHref)}
          aria-label={t("attendance.report.removeFilter", { name: text })}
          className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-pine hover:text-on-pine"
        >
          <X aria-hidden className="size-3.5" />
        </Button>
      </Tip>
    </span>
  );
}

/** Every filter, the sort and the view, applied as they change. */
function FilterFields({
  current,
  nowIso,
  resetKey,
  cycles,
  titles,
  groups,
  go,
}: {
  current: ReportFilterState;
  nowIso: string;
  resetKey: number;
  cycles: readonly Cycle[];
  titles: readonly Title[];
  groups: readonly Group[];
  go: (next: Partial<ReportFilterState>) => void;
}) {
  const { t } = useI18n();
  const quickLabel = useId();
  const { period, titleId, groupPublicId, sort, view } = current;
  const activeQuick = matchingQuickPeriod(period, new Date(nowIso));
  // "This Cycle" shows only while a Cycle covers today.
  const thisCycle = currentCyclePeriod(new Date(nowIso), cycles);
  const quickClass = `${btn.secondary} data-pressed:!bg-sunken data-pressed:font-bold data-pressed:text-ink-strong`;

  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-labelledby={quickLabel} className="flex min-w-0 max-w-full flex-col gap-1">
        <span id={quickLabel} className="text-xs font-bold text-mute">
          {t("attendance.report.quickFilters")}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {QUICK_PERIODS.map((preset) => {
            const on = activeQuick === preset;
            return (
              <Toggle
                key={preset}
                pressed={on}
                onPressedChange={() => go({ period: quickPeriod(preset, new Date()) })}
                className={quickClass}
              >
                {t(QUICK_LABELS[preset])}
              </Toggle>
            );
          })}
          {thisCycle && (
            <Toggle
              pressed={thisCycle.from === period.from && thisCycle.to === period.to}
              onPressedChange={() => go({ period: currentCyclePeriod(new Date(), cycles) ?? thisCycle })}
              className={quickClass}
            >
              {t("attendance.report.quickThisCycle")}
            </Toggle>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <PeriodFilters period={period} titleId={titleId} titles={titles} cycles={cycles} resetKey={resetKey} onChange={go} />
        <GroupFilterSelect value={groupPublicId} groups={groups} onChange={(g) => go({ groupPublicId: g })} />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field>
          <FieldLabel>{t("attendance.report.sort")}</FieldLabel>
          <SegmentedControl value={sort} onValueChange={(next) => next && go({ sort: next as ReportFilterState["sort"] })} className="!gap-0">
            {(["name", "rate"] as const).map((value) => (
              <SegmentedControlItem key={value} value={value} className={segment}>
                {t(value === "name" ? "attendance.report.sortName" : "attendance.report.sortRate")}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </Field>
        <Field>
          <FieldLabel>{t("attendance.report.view")}</FieldLabel>
          <SegmentedControl value={view} onValueChange={(next) => next && go({ view: next as ReportFilterState["view"] })} className="!gap-0">
            {(["matrix", "summary"] as const).map((value) => {
              const Icon = value === "matrix" ? Table2 : List;
              return (
                <SegmentedControlItem key={value} value={value} className={`${segment} grid-flow-col gap-1.5`}>
                  <Icon aria-hidden className="size-3.5 shrink-0" />
                  {t(value === "matrix" ? "attendance.report.viewMatrix" : "attendance.report.viewSummary")}
                </SegmentedControlItem>
              );
            })}
          </SegmentedControl>
        </Field>
      </div>
    </div>
  );
}

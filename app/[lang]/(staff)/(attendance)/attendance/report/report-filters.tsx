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
  matchingQuickPeriod,
  quickPeriod,
  reportHref,
  type QuickPeriod,
  type ReportFilterPill,
  type ReportFilterState,
} from "@/modules/attendance/report-period";
import { Dialog } from "@/components/dialog";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { btn, Dot, label } from "@/components/ui";

const QUICK_LABELS = {
  today: "attendance.report.quickToday",
  yesterday: "attendance.report.quickYesterday",
  thisWeek: "attendance.report.quickThisWeek",
  lastWeek: "attendance.report.quickLastWeek",
} as const satisfies Record<QuickPeriod, string>;

type Title = { id: number; name: string; retiredAt: string | null };
type Group = { id: number; publicId: string; name: string; color?: string | null; kind: GroupKind };

/**
 * The report's filters: a "Filters & sort" `button` opening a dialog with the period (start days,
 * facility time), the Roll call title, the Group or Club, the sort (name or Attendance rate) and
 * the layout view (spreadsheet matrix or summary), and the `pills`: every setting that differs from
 * its default, whose cross puts that setting back (null when all are at their defaults). The two
 * are placed apart by the caller. Each change goes to the URL, which the page reads.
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

  const button = (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-busy={pending}
        onClick={() => setOpen(true)}
        title={t("attendance.report.filters")}
        className={`${btn.secondary} ${pills.length > 0 ? "!text-pine" : ""}`}
      >
        <SlidersHorizontal aria-hidden />
        <span className="sr-only sm:not-sr-only">{t("attendance.report.filters")}</span>
        {pills.length > 0 && (
          <span className="inline-flex size-5 items-center justify-center rounded-full bg-pine text-[0.6875rem] font-bold text-on-pine tabular-nums">
            {pills.length}
          </span>
        )}
      </button>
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
            <button type="button" data-autofocus onClick={() => setOpen(false)} className={btn.primary}>
              {t("common.done")}
            </button>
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
      <button
        type="button"
        onClick={() => onRemove(pill.removeHref)}
        aria-label={t("attendance.report.removeFilter", { name: text })}
        title={t("attendance.report.removeFilter", { name: text })}
        className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-pine hover:text-on-pine"
      >
        <X aria-hidden className="size-3.5" />
      </button>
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
  const sortLabel = useId();
  const viewLabel = useId();
  const quickLabel = useId();
  const { period, titleId, groupPublicId, sort, view } = current;
  const activeQuick = matchingQuickPeriod(period, new Date(nowIso));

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
              <button
                key={preset}
                type="button"
                aria-pressed={on}
                onClick={() => go({ period: quickPeriod(preset, new Date()) })}
                className={on ? `${btn.secondary} !bg-sunken font-bold text-ink-strong` : btn.secondary}
              >
                {t(QUICK_LABELS[preset])}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <PeriodFilters period={period} titleId={titleId} titles={titles} cycles={cycles} resetKey={resetKey} onChange={go} />
        <GroupFilterSelect value={groupPublicId} groups={groups} onChange={(g) => go({ groupPublicId: g })} />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className={label}>
          <span id={sortLabel}>{t("attendance.report.sort")}</span>
          <div role="group" aria-labelledby={sortLabel} className="inline-flex items-center rounded-full bg-sunken p-0.5">
            {(["name", "rate"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={sort === value}
                onClick={() => go({ sort: value })}
                className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  sort === value ? "bg-surface text-ink-strong shadow-[var(--shadow-card)]" : "text-mute hover:text-ink"
                }`}
              >
                {t(value === "name" ? "attendance.report.sortName" : "attendance.report.sortRate")}
              </button>
            ))}
          </div>
        </div>
        <div className={label}>
          <span id={viewLabel}>{t("attendance.report.view")}</span>
          <div role="group" aria-labelledby={viewLabel} className="inline-flex items-center rounded-full bg-sunken p-0.5">
            {(["matrix", "summary"] as const).map((value) => {
              const Icon = value === "matrix" ? Table2 : List;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={view === value}
                  onClick={() => go({ view: value })}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                    view === value ? "bg-surface text-ink-strong shadow-[var(--shadow-card)]" : "text-mute hover:text-ink"
                  }`}
                >
                  <Icon aria-hidden className="size-3.5 shrink-0" />
                  {t(value === "matrix" ? "attendance.report.viewMatrix" : "attendance.report.viewSummary")}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

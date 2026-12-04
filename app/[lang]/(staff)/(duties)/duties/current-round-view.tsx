"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Copy, Printer } from "lucide-react";
import { Toast, type ToastState } from "@/components/toast";
import { Badge, Card, Dot, Empty, btn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { groupByDutyArea } from "@/modules/duties/duty-order";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { DutyAssignment, DutyPlanStudent } from "@/modules/duties/plans-model";
import {
  formatRoundHeading,
  formatRoundReadoutAsText,
  projectRoundReadout,
  type DutiesFilter,
  type RoundMatrixGroup,
  type RoundReadoutSubView,
  type RoundSource,
} from "@/modules/duties/workspace-model";
import { useDutiesLocale } from "./use-duties-workspace";

/**
 * Reusable Current Round readout used on `/duties` (#150) and inside the Current Round preview
 * drawer on `/duties/draft` (#152).
 *
 * - Supports **By student** (`Nr. | Student | Code + Full Duty name`, `-` when unassigned) and
 *   **By duty** (code, full name, instructions preview, assignees, unassigned & inactive badges).
 * - Respects the shared toolbar filters (`groupId`, `search`, `unassignedOnly`, `showInactive`).
 * - Provides **Print** (`window.print()` with `@media print` sheet styling) and **Copy as text**
 *   (matching the active sub-view and active filters, with `<Toast>` confirmation).
 */
export function CurrentRoundView({
  round,
  unassignedTargetAssignments,
  dutyTypes,
  students,
  groups,
  filter,
  isHistorical = false,
  onReturnToActive,
  compact = false,
}: {
  round: RoundSource;
  /** Optional active-round assignments so "Unassigned only" stays consistent on historical rounds. */
  unassignedTargetAssignments?: readonly DutyAssignment[];
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  groups: readonly RoundMatrixGroup[];
  filter: DutiesFilter;
  /** True when inspecting a historical (archived) round from `/duties`. */
  isHistorical?: boolean;
  /** One-click callback to return to the active round when viewing a historical round. */
  onReturnToActive?: () => void;
  /** Compact layout for rendering inside the `/duties/draft` preview drawer (#152). */
  compact?: boolean;
}) {
  const { t, f } = useI18n();
  const headingId = useId();
  const localeBundle = useDutiesLocale();
  const fullName = localeBundle.formatFullName;
  const [subView, setSubView] = useState<RoundReadoutSubView>("byStudent");
  const [toast, setToast] = useState<ToastState | null>(null);
  const [copiedRecently, setCopiedRecently] = useState(false);
  const toastId = useRef(0);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const heading = useMemo(
    () =>
      formatRoundHeading(
        round,
        f.date,
        t("duties.currentRound.draftPreviewTitle"),
        f.number,
      ),
    [round, f.date, f.number, t],
  );

  const subtitle = useMemo(() => {
    if (round.kind === "draft") {
      return t("duties.currentRound.draftPreviewMeta");
    }
    if (!round.plan.publishedAt) return null;
    return round.plan.publishedByName
      ? t("duties.active.publishedMeta", {
          time: f.dateTime(round.plan.publishedAt),
          name: round.plan.publishedByName,
        })
      : t("duties.active.publishedMetaNoAuthor", {
          time: f.dateTime(round.plan.publishedAt),
        });
  }, [round, f, t]);

  const { byStudent: studentModel, byDuty: dutyModel } = useMemo(
    () =>
      projectRoundReadout({
        round,
        unassignedTargetAssignments,
        dutyTypes,
        students,
        filter,
        groupBy: groups,
        locale: localeBundle,
      }),
    [round, unassignedTargetAssignments, dutyTypes, students, filter, groups, localeBundle],
  );
  const headed = studentModel.sections.some((s) => s.group !== null);

  const groupedDutyRows = useMemo(
    () => groupByDutyArea(dutyModel.rows, (row) => row.dutyType),
    [dutyModel.rows],
  );

  const showToast = (tone: ToastState["tone"], text: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, tone, text });
  };

  const handleCopyAsText = async () => {
    const labels = {
      unassigned: t("duties.badges.unassigned"),
      inactive: t("duties.badges.inactive"),
      retired: t("duties.badges.retired"),
      noGroup: t("students.groups.noGroup"),
      empty:
        subView === "byStudent"
          ? studentModel.totalEligibleCount === 0
            ? t("duties.student.noStudents")
            : t("duties.filters.noMatch")
          : dutyModel.totalDutyCount === 0
            ? t("duties.active.noActiveTypes")
            : t("duties.filters.noMatch"),
    };

    const text =
      subView === "byStudent"
        ? formatRoundReadoutAsText({
            view: "byStudent",
            heading,
            subtitle,
            rows: studentModel.rows,
            sections: studentModel.sections,
            formatFullName: fullName,
            labels,
          })
        : formatRoundReadoutAsText({
            view: "byDuty",
            heading,
            subtitle,
            rows: dutyModel.rows,
            formatFullName: fullName,
            labels,
          });

    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(text);
      showToast("ok", t("duties.currentRound.copied"));
      setCopiedRecently(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedRecently(false), 2000);
    } catch {
      showToast("error", t("duties.currentRound.copyFailed"));
    }
  };

  const handlePrint = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  const tabClass = (active: boolean) =>
    `cursor-pointer rounded-full px-3.5 py-1.5 text-sm transition-all ${
      active
        ? "bg-surface font-bold text-ink-strong shadow-[var(--shadow-card)]"
        : "font-semibold text-mute hover:text-ink"
    }`;

  const statusBadge =
    round.kind === "active" ? (
      <Badge tone="pine">{t("duties.badges.active")}</Badge>
    ) : round.kind === "draft" ? (
      <Badge tone="info">{t("duties.badges.draft")}</Badge>
    ) : (
      <Badge tone="neutral">{t("duties.badges.archived")}</Badge>
    );

  const renderDutyGrid = (rows: typeof dutyModel.rows) => (
    <div
      className={`grid grid-cols-1 gap-3 ${
        compact ? "" : "lg:grid-cols-2"
      } print:grid-cols-1 print:gap-2`}
    >
      {rows.map((row) => (
        <Card
          key={row.dutyType.id}
          className="duties-print-card print:rounded-none print:border-b print:border-line print:px-0 print:py-2 print:shadow-none"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex min-w-9 items-center justify-center rounded-full px-2 py-0.5 text-xs font-bold ${
                row.isRetired
                  ? "bg-sunken text-faint line-through"
                  : row.isUnassigned
                    ? "bg-warn-soft text-warn"
                    : "bg-sunken text-ink-strong"
              }`}
            >
              {row.dutyType.code}
            </span>
            <h4
              className={`text-sm font-bold ${
                row.isRetired ? "text-mute line-through decoration-faint/60" : "text-ink-strong"
              }`}
            >
              {row.dutyType.name}
            </h4>
            {row.isUnassigned && (
              <Badge tone="warn">{t("duties.badges.unassigned")}</Badge>
            )}
            {row.isRetired && (
              <Badge tone="neutral">{t("duties.badges.retired")}</Badge>
            )}
          </div>

          {row.dutyType.description && (
            <p className="mt-1.5 line-clamp-3 whitespace-pre-line text-xs text-mute print:line-clamp-none">
              {row.dutyType.description}
            </p>
          )}

          {row.assignees.length === 0 ? (
            <p className="mt-2.5 text-xs text-faint">
              {t("duties.currentRound.noAssignees")}
            </p>
          ) : (
            <ul className="mt-2.5 flex flex-wrap gap-1.5">
              {row.assignees.map((s) => (
                <li
                  key={s.id}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-medium print:rounded-none print:bg-transparent print:px-0 print:py-0 print:after:content-[','] print:last:after:content-[''] ${
                    s.isActive ? "bg-sunken text-ink" : "bg-danger-soft text-danger"
                  }`}
                >
                  <span>{fullName(s)}</span>
                  {!s.isActive && (
                    <Badge tone="danger">{t("duties.badges.inactive")}</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Historical round indicator banner with one-click return to active round */}
      {isHistorical && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-info-soft px-3.5 py-2 text-xs font-semibold text-info print:hidden">
          <span>{t("duties.currentRound.viewingHistorical", { title: heading })}</span>
          {onReturnToActive && (
            <button
              type="button"
              onClick={onReturnToActive}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-xs font-bold text-ink shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-lift)]"
            >
              <ArrowLeft className="size-3.5 rtl:rotate-180" aria-hidden />
              <span>{t("duties.currentRound.backToActive")}</span>
            </button>
          )}
        </div>
      )}

      {/* Sub-view switcher (By student / By duty) + Copy as text & Print actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div
          role="tablist"
          aria-label={t("duties.views.label")}
          className="inline-flex rounded-full bg-sunken p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === "byStudent"}
            onClick={() => setSubView("byStudent")}
            className={tabClass(subView === "byStudent")}
          >
            {t("duties.views.byStudent")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === "byDuty"}
            onClick={() => setSubView("byDuty")}
            className={tabClass(subView === "byDuty")}
          >
            {t("duties.views.byDuty")}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={handleCopyAsText} className={btn.secondary}>
            {copiedRecently ? <Check aria-hidden className="text-ok" /> : <Copy aria-hidden />}
            <span>{t("duties.currentRound.copyAsText")}</span>
          </button>
          <button type="button" onClick={handlePrint} className={btn.secondary}>
            <Printer aria-hidden />
            <span>{t("duties.currentRound.print")}</span>
          </button>
        </div>
      </div>

      {/* Printable Current Round sheet */}
      <div data-duties-print-sheet className="duties-print-sheet flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-1 print:border-b print:border-line print:px-0 print:pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={headingId} className="text-base font-bold text-ink-strong print:text-lg">
              {heading}
            </h2>
            <span className="print:hidden">{statusBadge}</span>
          </div>
          {subtitle && <p className="text-xs text-mute">{subtitle}</p>}
        </div>

        {subView === "byStudent" ? (
          <Card className="overflow-hidden p-0 print:rounded-none print:shadow-none">
            {studentModel.totalEligibleCount === 0 ? (
              <div className="p-4">
                <Empty>{t("duties.student.noStudents")}</Empty>
              </div>
            ) : studentModel.rows.length === 0 ? (
              <div className="p-4">
                <Empty>{t("duties.filters.noMatch")}</Empty>
              </div>
            ) : (
              <div
                role="region"
                tabIndex={0}
                aria-labelledby={headingId}
                className="overflow-x-auto focus-visible:ring-2 focus-visible:ring-pine/30 focus-visible:outline-none print:overflow-visible"
              >
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-line">
                      <th
                        scope="col"
                        className="w-12 px-3 py-2 text-start text-xs font-bold text-mute"
                      >
                        {t("duties.matrix.numberColumn")}
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-start text-xs font-bold text-mute"
                      >
                        {t("duties.matrix.studentColumn")}
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-start text-xs font-bold text-mute"
                      >
                        {t("duties.currentRound.dutyColumn")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {studentModel.sections.flatMap((section) => [
                      headed && (
                        <tr key={`section-${section.group?.id ?? "none"}`} className="bg-ground">
                          <th
                            scope="colgroup"
                            colSpan={3}
                            className="px-3 pt-3 pb-1.5 text-start text-xs font-bold text-mute"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              {section.group && <Dot color={section.group.color} />}
                              <span className="truncate">
                                {section.group?.name ?? t("students.groups.noGroup")}
                              </span>
                              <span className="font-normal text-faint">{f.number(section.rows.length)}</span>
                            </span>
                          </th>
                        </tr>
                      ),
                      ...section.rows.map((row) => (
                        <tr
                          key={row.student.id}
                          className={
                            row.isFlaggedInactive
                              ? "bg-danger-soft/45"
                              : "hover:bg-surface-hover/70"
                          }
                        >
                          <td className="px-3 py-2 align-top text-xs text-faint">
                            {f.number(row.rowNumber)}
                          </td>
                          <th scope="row" className="px-3 py-2 text-start align-top font-normal">
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <span
                                className={
                                  row.isFlaggedInactive
                                    ? "font-semibold text-danger"
                                    : row.student.isActive
                                      ? "font-medium text-ink"
                                      : "font-medium text-mute"
                                }
                              >
                                {fullName(row.student)}
                              </span>
                              {!row.student.isActive && (
                                <Badge tone={row.isFlaggedInactive ? "danger" : "neutral"}>
                                  {t("duties.badges.inactive")}
                                </Badge>
                              )}
                            </span>
                          </th>
                          <td className="px-3 py-2 align-top">
                            {row.isEmpty ? (
                              <span
                                aria-label={t("duties.matrix.unassignedCell")}
                                className="text-xs text-faint"
                              >
                                -
                              </span>
                            ) : (
                              <ul className="flex flex-wrap gap-x-3 gap-y-1">
                                {row.duties.map((duty) => {
                                  const retired = duty.retiredAt !== null;
                                  return (
                                    <li
                                      key={duty.id}
                                      className="inline-flex flex-wrap items-center gap-1.5"
                                    >
                                      <span
                                        className={`inline-flex min-w-8 items-center justify-center rounded-full px-1.5 py-0.5 text-[0.6875rem] leading-tight font-bold ${
                                          retired
                                            ? "bg-sunken text-faint line-through"
                                            : "bg-sunken text-ink-strong"
                                        }`}
                                      >
                                        {duty.code}
                                      </span>
                                      <span
                                        className={
                                          retired
                                            ? "text-mute line-through decoration-faint/60"
                                            : "text-ink"
                                        }
                                      >
                                        {duty.name}
                                      </span>
                                      {retired && (
                                        <Badge tone="neutral">{t("duties.badges.retired")}</Badge>
                                      )}
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </td>
                        </tr>
                      )),
                    ])}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        ) : dutyModel.totalDutyCount === 0 ? (
          <Card className="print:rounded-none print:shadow-none">
            <Empty>{t("duties.active.noActiveTypes")}</Empty>
          </Card>
        ) : dutyModel.rows.length === 0 ? (
          <Card className="print:rounded-none print:shadow-none">
            <Empty>{t("duties.filters.noMatch")}</Empty>
          </Card>
        ) : groupedDutyRows.showHeaders ? (
          <div className="flex flex-col gap-4 print:gap-3">
            {groupedDutyRows.groups.map((group) => (
              <section key={group.areaId} className="flex flex-col gap-2 print:gap-1.5">
                <h3 className="px-1 text-xs font-bold text-mute print:border-b print:border-line print:px-0 print:pb-1 print:text-sm print:text-ink-strong">
                  {group.areaName}
                </h3>
                {renderDutyGrid(group.items)}
              </section>
            ))}
          </div>
        ) : (
          renderDutyGrid(dutyModel.rows)
        )}
      </div>

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

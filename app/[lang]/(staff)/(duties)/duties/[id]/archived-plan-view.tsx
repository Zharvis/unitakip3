"use client";

import { useMemo, useState } from "react";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { Badge, Card, Dot, Empty, input, label } from "@/components/ui";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { groupByDutyArea } from "@/modules/duties/duty-order";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { DutyAssignment, DutyPlanStudent } from "@/modules/duties/plans-model";
import { projectRoundReadout } from "@/modules/duties/workspace-model";
import { useDutiesLocale } from "../use-duties-workspace";

type Tab = "byDuty" | "byStudent";

/**
 * Interactive read-only viewer for one archived Duty plan (`/duties/[id]`), switching between
 * By Duty and By Student (with Group/Club filter and name search). Preserves retired Duty types
 * with a "Retired" badge and flags deactivated Students as "Inactive".
 */
export function ArchivedPlanView({
  dutyTypes,
  assignments,
  students,
  groups,
}: {
  dutyTypes: readonly DutyType[];
  assignments: readonly DutyAssignment[];
  students: readonly DutyPlanStudent[];
  groups: readonly { id: number; publicId: string; name: string; kind: GroupKind; color: string | null }[];
}) {
  const { t, f } = useI18n();
  const localeBundle = useDutiesLocale();
  const fullName = localeBundle.formatFullName;
  const [tab, setTab] = useState<Tab>("byDuty");
  const [groupId, setGroupId] = useState<number | null>(null);
  const [search, setSearch] = useState("");

  const { byDuty, byStudent } = useMemo(
    () =>
      projectRoundReadout({
        round: { assignments },
        dutyTypes,
        students,
        filter: { groupId, search, unassignedOnly: false },
        assignedOnly: true,
        groupBy: groups,
        locale: localeBundle,
      }),
    [assignments, dutyTypes, students, groupId, search, groups, localeBundle],
  );
  const headed = byStudent.sections.some((s) => s.group !== null);

  const groupedDutyRows = useMemo(
    () => groupByDutyArea(byDuty.rows, (row) => row.dutyType),
    [byDuty.rows],
  );

  const tabClass = (active: boolean) =>
    `rounded-full px-3.5 py-1.5 text-sm transition-all cursor-pointer ${
      active
        ? "bg-surface font-bold text-ink-strong shadow-[var(--shadow-card)]"
        : "font-semibold text-mute hover:text-ink"
    }`;

  const renderDutyCards = (rows: typeof byDuty.rows) => (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      {rows.map(({ dutyType, assignees }) => (
        <Card key={dutyType.id}>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={dutyType.retiredAt !== null ? "neutral" : "pine"}>
              {dutyType.code}
            </Badge>
            <h3 className="text-base font-bold text-ink">{dutyType.name}</h3>
            {dutyType.retiredAt !== null && (
              <Badge tone="slate">{t("duties.badges.retired")}</Badge>
            )}
          </div>
          {dutyType.description && (
            <p className="mt-1 whitespace-pre-line text-xs text-mute">
              {dutyType.description}
            </p>
          )}
          {assignees.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2">
              {assignees.map((s) => (
                <li
                  key={s.id}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium ${
                    s.isActive ? "bg-sunken text-ink" : "bg-danger-soft text-danger"
                  }`}
                >
                  <span>{fullName(s)}</span>
                  {!s.isActive && <Badge tone="red">{t("duties.badges.inactive")}</Badge>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div
        role="tablist"
        aria-label={t("duties.views.label")}
        className="inline-flex self-start rounded-full bg-sunken p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "byDuty"}
          onClick={() => setTab("byDuty")}
          className={tabClass(tab === "byDuty")}
        >
          {t("duties.views.byDuty")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "byStudent"}
          onClick={() => setTab("byStudent")}
          className={tabClass(tab === "byStudent")}
        >
          {t("duties.views.byStudent")}
        </button>
      </div>

      {tab === "byDuty" ? (
        byDuty.rows.length === 0 ? (
          <Card>
            <Empty>{t("duties.archive.noAssignments")}</Empty>
          </Card>
        ) : groupedDutyRows.showHeaders ? (
          <div className="flex flex-col gap-4">
            {groupedDutyRows.groups.map((group) => (
              <section key={group.areaId} className="flex flex-col gap-2">
                <h2 className="px-1 text-xs font-bold text-mute">{group.areaName}</h2>
                {renderDutyCards(group.items)}
              </section>
            ))}
          </div>
        ) : (
          renderDutyCards(byDuty.rows)
        )
      ) : (
        <div className="flex flex-col gap-4">
          <Card>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <GroupFilterSelect
                value={groups.find((g) => g.id === groupId)?.publicId ?? null}
                groups={groups}
                onChange={(publicId) => setGroupId(groups.find((g) => g.publicId === publicId)?.id ?? null)}
              />
              <label className={label}>
                {t("duties.filters.search")}
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("duties.filters.searchPlaceholder")}
                  className={input}
                />
              </label>
            </div>
          </Card>

          <Card>
            {byStudent.totalEligibleCount === 0 ? (
              <Empty>{t("duties.archive.noAssignments")}</Empty>
            ) : byStudent.rows.length === 0 ? (
              <Empty>{t("duties.filters.noMatch")}</Empty>
            ) : (
              <div className="flex flex-col gap-4">
                {byStudent.sections.map(({ group, rows: sectionRows }) => {
                  const heading = group?.name ?? t("students.groups.noGroup");
                  return (
                    <section key={group?.id ?? "none"} aria-label={headed ? heading : undefined}>
                      {headed && (
                        <h3 className="flex items-center gap-1.5 px-1 pb-1.5 text-xs font-bold text-mute">
                          {group && <Dot color={group.color} />}
                          <span className="truncate">{heading}</span>
                          <span className="font-normal text-faint">{f.number(sectionRows.length)}</span>
                        </h3>
                      )}
                      <ul className="-my-1 flex flex-col divide-y divide-line">
                        {sectionRows.map(({ student, duties }) => (
                          <li
                            key={student.id}
                            className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`text-sm font-semibold ${student.isActive ? "text-ink" : "text-danger"}`}
                              >
                                {fullName(student)}
                              </span>
                              {!student.isActive && <Badge tone="red">{t("duties.badges.inactive")}</Badge>}
                              <Badge tone="slate">
                                {t("duties.student.dutyCount", { count: duties.length })}
                              </Badge>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {duties.map((d) => (
                                <span
                                  key={d.id}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-sunken px-2.5 py-0.5 text-xs font-medium text-ink"
                                >
                                  <span
                                    className={`font-bold ${d.retiredAt !== null ? "text-faint line-through" : "text-ink-strong"}`}
                                  >
                                    {d.code}
                                  </span>
                                  <span className={d.retiredAt !== null ? "text-mute" : ""}>{d.name}</span>
                                  {d.retiredAt !== null && (
                                    <Badge tone="slate">{t("duties.badges.retired")}</Badge>
                                  )}
                                </span>
                              ))}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

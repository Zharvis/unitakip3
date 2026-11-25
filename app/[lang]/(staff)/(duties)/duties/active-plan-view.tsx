"use client";

import { useMemo, useState } from "react";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { Badge, Card, Empty, input, label } from "@/components/ui";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import {
  filterStudentRows,
  groupByDuty,
  groupByStudent,
  type DutyAssignment,
  type DutyPlanStudent,
} from "@/modules/duties/plans-model";

type Tab = "byDuty" | "byStudent";

/**
 * Interactive read-only viewer for the active Duty plan on `/duties`, switching between By Duty
 * and By Student (with Group/Club filter, name search, and Unassigned-only toggle).
 */
export function ActivePlanView({
  dutyTypes,
  assignments,
  students,
  groups,
}: {
  dutyTypes: readonly DutyType[];
  assignments: readonly DutyAssignment[];
  students: readonly DutyPlanStudent[];
  groups: readonly { id: number; name: string; kind: GroupKind }[];
}) {
  const { locale, t, f } = useI18n();
  const [tab, setTab] = useState<Tab>("byDuty");
  const [groupId, setGroupId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [unassignedOnly, setUnassignedOnly] = useState(false);

  const studentsById = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const activeStudents = useMemo(() => students.filter((s) => s.isActive), [students]);

  const compareNames = useMemo(
    () => (a: DutyPlanStudent, b: DutyPlanStudent) =>
      f.compare(
        t("common.sortName", { first: a.firstName, last: a.lastName }),
        t("common.sortName", { first: b.firstName, last: b.lastName }),
      ),
    [f, t],
  );

  const fullName = useMemo(
    () => (s: DutyPlanStudent) => t("common.fullName", { first: s.firstName, last: s.lastName }),
    [t],
  );

  const dutyRows = useMemo(
    () => groupByDuty(dutyTypes, assignments, studentsById, compareNames),
    [dutyTypes, assignments, studentsById, compareNames],
  );

  const allStudentRows = useMemo(
    () => groupByStudent(activeStudents, dutyTypes, assignments, compareNames),
    [activeStudents, dutyTypes, assignments, compareNames],
  );

  const filteredStudentRows = useMemo(
    () => filterStudentRows(allStudentRows, { groupId, search, unassignedOnly }, fullName, locale),
    [allStudentRows, groupId, search, unassignedOnly, fullName, locale],
  );

  const tabClass = (active: boolean) =>
    `rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors cursor-pointer ${
      active
        ? "bg-pine text-on-pine"
        : "bg-surface text-mute shadow-[var(--shadow-card)] hover:text-ink"
    }`;

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label={t("duties.views.label")} className="flex flex-wrap gap-2">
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
        dutyRows.length === 0 ? (
          <Card>
            <Empty>{t("duties.active.noActiveTypes")}</Empty>
          </Card>
        ) : (
          <div className="flex flex-col gap-3">
            {dutyRows.map(({ dutyType, assignees, isUnassigned }) => (
              <Card key={dutyType.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-ink">{dutyType.name}</h3>
                  {isUnassigned && <Badge tone="amber">{t("duties.badges.unassigned")}</Badge>}
                </div>
                {dutyType.description && (
                  <p className="mt-1 whitespace-pre-line text-xs text-mute">{dutyType.description}</p>
                )}
                {assignees.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {assignees.map((s) => (
                      <li
                        key={s.id}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium ${
                          s.isActive ? "bg-sunken text-ink" : "bg-danger-soft/70 text-danger"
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
        )
      ) : (
        <div className="flex flex-col gap-4">
          <Card>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:items-end">
              <GroupFilterSelect value={groupId} groups={groups} onChange={setGroupId} />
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
              <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={unassignedOnly}
                  onChange={(e) => setUnassignedOnly(e.target.checked)}
                  className="size-4 accent-pine"
                />
                {t("duties.filters.unassignedOnly")}
              </label>
            </div>
          </Card>

          <Card>
            {activeStudents.length === 0 ? (
              <Empty>{t("duties.student.noStudents")}</Empty>
            ) : filteredStudentRows.length === 0 ? (
              <Empty>{t("duties.filters.noMatch")}</Empty>
            ) : (
              <ul className="-my-2 flex flex-col divide-y divide-line">
                {filteredStudentRows.map(({ student, duties, dutyCount }) => (
                  <li
                    key={student.id}
                    className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-ink">{fullName(student)}</span>
                      <Badge tone={dutyCount === 0 ? "amber" : "slate"}>
                        {t("duties.student.dutyCount", { count: dutyCount })}
                      </Badge>
                    </div>
                    {duties.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {duties.map((d) => (
                          <span
                            key={d.id}
                            className="rounded-full bg-sunken px-2.5 py-0.5 text-xs font-medium text-ink"
                          >
                            {d.name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-xs text-mute">{t("duties.student.noDuties")}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

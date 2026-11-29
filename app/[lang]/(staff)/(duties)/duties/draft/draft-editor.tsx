"use client";

import { useMemo, useState, useTransition } from "react";
import { Check, LoaderCircle, Plus, Save, Send, Trash2, X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { Badge, Card, Empty, Notice, btn, input, label } from "@/components/ui";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import type { Message } from "@/lib/i18n/core";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import {
  DUTY_PLAN_TITLE_MAX,
  filterStudentRows,
  groupByDuty,
  groupByStudent,
  summarizeDraftPublish,
  type DutyAssignment,
  type DutyPlanMeta,
  type DutyPlanStudent,
} from "@/modules/duties/plans-model";
import {
  assignDraftStudent,
  discardDraft,
  publishDraft,
  saveDraftTitle,
  unassignDraftStudent,
} from "../actions";

type Tab = "byDuty" | "byStudent";

/**
 * Shared draft Duty plan editor (`/duties/draft`). Every add/remove persists immediately via
 * Server Actions so any Staff member can pick up or finish the draft seamlessly.
 */
export function DraftEditor({
  draft,
  draftAssignments,
  activeAssignments,
  dutyTypes,
  allDutyTypes,
  students,
  groups,
}: {
  draft: DutyPlanMeta;
  draftAssignments: readonly DutyAssignment[];
  activeAssignments: readonly DutyAssignment[];
  /** Active (non-retired) Duty types in canonical display order. */
  dutyTypes: readonly DutyType[];
  /** All Duty types (used for resolving names of any active-plan hints). */
  allDutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  groups: readonly { id: number; name: string; kind: GroupKind }[];
}) {
  const { locale, t, f } = useI18n();
  const [tab, setTab] = useState<Tab>("byDuty");
  const [pickerDutyId, setPickerDutyId] = useState<number | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  // Filters shared between By Student tab and the Add Student dialog.
  const [groupId, setGroupId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [unassignedOnly, setUnassignedOnly] = useState(false);

  const [mutationError, setMutationError] = useState<Message | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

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
    () => groupByDuty(dutyTypes, draftAssignments, studentsById, compareNames),
    [dutyTypes, draftAssignments, studentsById, compareNames],
  );

  const draftStudentRows = useMemo(
    () => groupByStudent(activeStudents, dutyTypes, draftAssignments, compareNames),
    [activeStudents, dutyTypes, draftAssignments, compareNames],
  );

  const draftCountByStudent = useMemo(
    () => new Map(draftStudentRows.map((r) => [r.student.id, r.dutyCount])),
    [draftStudentRows],
  );

  // Each Student's current active plan Duty names (canonical order) for inline "Currently: …" hints.
  const activeDutiesByStudent = useMemo(() => {
    const rows = groupByStudent(activeStudents, allDutyTypes, activeAssignments, compareNames);
    return new Map(rows.map((r) => [r.student.id, r.duties.map((d) => d.name)]));
  }, [activeStudents, allDutyTypes, activeAssignments, compareNames]);

  const filteredStudentRows = useMemo(
    () => filterStudentRows(draftStudentRows, { groupId, search, unassignedOnly }, fullName, locale),
    [draftStudentRows, groupId, search, unassignedOnly, fullName, locale],
  );

  const assignedSet = useMemo(
    () => new Set(draftAssignments.map((a) => `${a.dutyTypeId}:${a.studentId}`)),
    [draftAssignments],
  );

  const publishSummary = useMemo(
    () =>
      summarizeDraftPublish({
        dutyTypes,
        activeAssignments,
        draftAssignments,
        studentsById,
      }),
    [dutyTypes, activeAssignments, draftAssignments, studentsById],
  );

  const pickerDuty = pickerDutyId !== null ? (dutyTypes.find((d) => d.id === pickerDutyId) ?? null) : null;

  const pickerCandidates = useMemo(() => {
    if (!pickerDuty) return [];
    const available = draftStudentRows.filter(
      (r) => !assignedSet.has(`${pickerDuty.id}:${r.student.id}`),
    );
    return filterStudentRows(available, { groupId, search, unassignedOnly: false }, fullName, locale);
  }, [pickerDuty, draftStudentRows, assignedSet, groupId, search, fullName, locale]);

  function handleAssign(dutyTypeId: number, studentId: number) {
    const key = `add:${dutyTypeId}:${studentId}`;
    setMutationError(null);
    setBusyKey(key);
    startTransition(async () => {
      const res = await assignDraftStudent(draft.id, dutyTypeId, studentId);
      setBusyKey(null);
      if (res?.error) setMutationError(res.error);
    });
  }

  function handleRemove(dutyTypeId: number, studentId: number) {
    const key = `rem:${dutyTypeId}:${studentId}`;
    setMutationError(null);
    setBusyKey(key);
    startTransition(async () => {
      const res = await unassignDraftStudent(draft.id, dutyTypeId, studentId);
      setBusyKey(null);
      if (res?.error) setMutationError(res.error);
    });
  }

  const currentHint = (studentId: number) => {
    const names = activeDutiesByStudent.get(studentId);
    if (!names || names.length === 0) return null;
    return t("duties.student.currently", { duties: names.join(", ") });
  };

  const tabClass = (active: boolean) =>
    `rounded-full px-3.5 py-1.5 text-sm transition-all cursor-pointer ${
      active
        ? "bg-surface font-bold text-ink-strong shadow-[var(--shadow-card)]"
        : "font-semibold text-mute hover:text-ink"
    }`;

  return (
    <div className="flex flex-col gap-4">
      {/* Blocking banner when any Student in the draft has become inactive */}
      {!publishSummary.canPublish && (
        <section role="alert" className="rounded-[var(--radius-room)] bg-danger-soft p-4">
          <p className="text-sm font-bold text-danger">{t("duties.draft.inactiveBannerTitle")}</p>
          <p className="mt-1 text-xs text-danger">{t("duties.draft.inactiveBannerNote")}</p>
          <ul className="mt-3 flex flex-col gap-2">
            {publishSummary.inactiveAssignments.map(({ dutyType, student }) => {
              const key = `rem:${dutyType.id}:${student.id}`;
              return (
                <li
                  key={`${dutyType.id}:${student.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2 text-sm shadow-[var(--shadow-card)]"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">{fullName(student)}</span>
                    <Badge tone="red">{t("duties.badges.inactive")}</Badge>
                    <span className="text-xs text-mute">· {dutyType.name}</span>
                  </div>
                  <button
                    type="button"
                    disabled={isPending && busyKey === key}
                    onClick={() => handleRemove(dutyType.id, student.id)}
                    className={btn.danger}
                  >
                    {isPending && busyKey === key ? (
                      <LoaderCircle className="animate-spin" aria-hidden />
                    ) : (
                      <X aria-hidden />
                    )}
                    {t("duties.draft.remove")}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Title editor + Publish / Discard bar */}
      <Card>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <ActionForm
              key={draft.title ?? ""}
              action={saveDraftTitle}
              className="flex min-w-0 flex-1 flex-wrap items-end gap-2"
            >
              <input type="hidden" name="draftId" value={draft.id} />
              <label className={`${label} min-w-0 flex-1 sm:max-w-sm`}>
                {t("duties.draft.planTitle")}
                <input
                  name="title"
                  maxLength={DUTY_PLAN_TITLE_MAX}
                  defaultValue={draft.title ?? ""}
                  placeholder={t("duties.draft.planTitlePlaceholder")}
                  className={input}
                />
              </label>
              <SubmitButton variant="secondary">
                <Save aria-hidden />
                {t("common.save")}
              </SubmitButton>
            </ActionForm>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setDiscardOpen(true)}
                className={btn.danger}
              >
                <Trash2 aria-hidden />
                {t("duties.draft.discard")}
              </button>
              <button
                type="button"
                disabled={!publishSummary.canPublish}
                onClick={() => setPublishOpen(true)}
                className={btn.primary}
              >
                <Send aria-hidden />
                {t("duties.draft.publish")}
              </button>
            </div>
          </div>

          <p className="text-xs text-mute">{t("duties.draft.sharedHint")}</p>
        </div>
      </Card>

      {mutationError && <Notice tone="red">{t.message(mutationError)}</Notice>}

      {/* View switcher */}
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
        dutyRows.length === 0 ? (
          <Card>
            <Empty>{t("duties.active.noActiveTypes")}</Empty>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {dutyRows.map(({ dutyType, assignees, isUnassigned }) => (
              <Card key={dutyType.id}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-ink">{dutyType.name}</h3>
                      {isUnassigned && <Badge tone="amber">{t("duties.badges.unassigned")}</Badge>}
                    </div>
                    {dutyType.description && (
                      <p className="mt-1 whitespace-pre-line text-xs text-mute">
                        {dutyType.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPickerDutyId(dutyType.id)}
                    className={btn.secondary}
                  >
                    <Plus aria-hidden />
                    {t("duties.draft.addStudent")}
                  </button>
                </div>

                {assignees.length > 0 && (
                  <ul className="mt-3 flex flex-col divide-y divide-line">
                    {assignees.map((s) => {
                      const remKey = `rem:${dutyType.id}:${s.id}`;
                      const count = draftCountByStudent.get(s.id) ?? 0;
                      const hint = s.isActive ? currentHint(s.id) : null;
                      return (
                        <li
                          key={s.id}
                          className="flex items-center justify-between gap-2 py-2"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`text-sm font-medium ${s.isActive ? "text-ink" : "text-danger"}`}
                              >
                                {fullName(s)}
                              </span>
                              {!s.isActive ? (
                                <Badge tone="red">{t("duties.badges.inactive")}</Badge>
                              ) : (
                                <Badge tone="slate">
                                  {t("duties.student.dutyCount", { count })}
                                </Badge>
                              )}
                            </div>
                            {hint && <p className="mt-0.5 text-xs text-mute">{hint}</p>}
                          </div>
                          <button
                            type="button"
                            disabled={isPending && busyKey === remKey}
                            onClick={() => handleRemove(dutyType.id, s.id)}
                            title={t("duties.draft.removeStudentFromDuty", {
                              name: fullName(s),
                              duty: dutyType.name,
                            })}
                            aria-label={t("duties.draft.removeStudentFromDuty", {
                              name: fullName(s),
                              duty: dutyType.name,
                            })}
                            className={btn.dangerIcon}
                          >
                            {isPending && busyKey === remKey ? (
                              <LoaderCircle className="animate-spin" aria-hidden />
                            ) : (
                              <X aria-hidden />
                            )}
                          </button>
                        </li>
                      );
                    })}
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
                {filteredStudentRows.map(({ student, dutyCount }) => {
                  const hint = currentHint(student.id);
                  return (
                    <li key={student.id} className="flex flex-col gap-2 py-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-ink">
                            {fullName(student)}
                          </span>
                          <Badge tone={dutyCount === 0 ? "amber" : "slate"}>
                            {t("duties.student.dutyCount", { count: dutyCount })}
                          </Badge>
                        </div>
                        {hint && <p className="mt-0.5 text-xs text-mute">{hint}</p>}
                      </div>

                      {dutyTypes.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {dutyTypes.map((d) => {
                            const assigned = assignedSet.has(`${d.id}:${student.id}`);
                            const key = `${assigned ? "rem" : "add"}:${d.id}:${student.id}`;
                            const busy = isPending && busyKey === key;
                            return (
                              <button
                                key={d.id}
                                type="button"
                                disabled={busy}
                                aria-pressed={assigned}
                                onClick={() =>
                                  assigned
                                    ? handleRemove(d.id, student.id)
                                    : handleAssign(d.id, student.id)
                                }
                                className={`inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors disabled:opacity-50 ${
                                  assigned
                                    ? "bg-pine text-on-pine hover:bg-pine-hover"
                                    : "bg-sunken text-mute hover:text-ink"
                                }`}
                              >
                                {busy ? (
                                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                                ) : assigned ? (
                                  <Check className="size-3.5" aria-hidden />
                                ) : (
                                  <Plus className="size-3.5" aria-hidden />
                                )}
                                {d.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      )}

      {/* Add Student picker Dialog */}
      {pickerDuty && (
        <Dialog
          title={t("duties.draft.addToDuty", { duty: pickerDuty.name })}
          onClose={() => setPickerDutyId(null)}
          swipeToClose
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
          </div>

          {activeStudents.length === 0 ? (
            <Empty>{t("duties.student.noStudents")}</Empty>
          ) : pickerCandidates.length === 0 ? (
            <Empty>
              {groupId !== null || search.trim() !== ""
                ? t("duties.filters.noMatch")
                : t("duties.draft.allAssigned")}
            </Empty>
          ) : (
            <ul className="flex max-h-80 flex-col divide-y divide-line overflow-y-auto">
              {pickerCandidates.map(({ student, dutyCount }) => {
                const addKey = `add:${pickerDuty.id}:${student.id}`;
                const busy = isPending && busyKey === addKey;
                const hint = currentHint(student.id);
                return (
                  <li
                    key={student.id}
                    className="flex items-center justify-between gap-2 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-ink">{fullName(student)}</span>
                        <Badge tone="slate">
                          {t("duties.student.dutyCount", { count: dutyCount })}
                        </Badge>
                      </div>
                      {hint && <p className="mt-0.5 text-xs text-mute">{hint}</p>}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleAssign(pickerDuty.id, student.id)}
                      className={`${btn.secondary} shrink-0`}
                    >
                      {busy ? (
                        <LoaderCircle className="animate-spin" aria-hidden />
                      ) : (
                        <Plus aria-hidden />
                      )}
                      {t("duties.draft.add")}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Dialog>
      )}

      {/* Publish confirmation Dialog */}
      {publishOpen && (
        <Dialog
          title={t("duties.draft.publishTitle")}
          onClose={() => setPublishOpen(false)}
          swipeToClose
        >
          <div className="flex flex-col gap-3 text-sm text-ink">
            {publishSummary.changedStudentCount === 0 ? (
              <p>{t("duties.draft.publishNoChanges")}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {publishSummary.updatedStudentCount > 0 && (
                  <li>
                    {t("duties.draft.publishUpdatedCount", {
                      count: publishSummary.updatedStudentCount,
                    })}
                  </li>
                )}
                {publishSummary.clearedStudentCount > 0 && (
                  <li>
                    {t("duties.draft.publishClearedCount", {
                      count: publishSummary.clearedStudentCount,
                    })}
                  </li>
                )}
              </ul>
            )}

            {publishSummary.unassignedDutyTypes.length > 0 && (
              <Notice tone="amber">
                {t("duties.draft.publishUnassignedWarning", {
                  count: publishSummary.unassignedDutyTypes.length,
                  names: publishSummary.unassignedDutyTypes.map((d) => d.name).join(", "),
                })}
              </Notice>
            )}

            <p className="text-xs text-mute">{t("duties.draft.publishArchiveNote")}</p>
          </div>

          <ActionForm
            action={publishDraft}
            className="flex flex-wrap justify-end gap-2"
          >
            <button
              type="button"
              onClick={() => setPublishOpen(false)}
              className={btn.secondary}
            >
              {t("common.cancel")}
            </button>
            <SubmitButton disabled={!publishSummary.canPublish}>
              <Send aria-hidden />
              {t("duties.draft.publishConfirm")}
            </SubmitButton>
          </ActionForm>
        </Dialog>
      )}

      {/* Discard confirmation Dialog */}
      {discardOpen && (
        <Dialog
          title={t("duties.draft.discardTitle")}
          onClose={() => setDiscardOpen(false)}
          swipeToClose
        >
          <p className="text-sm text-ink">{t("duties.draft.discardConfirm")}</p>
          <ActionForm
            action={discardDraft}
            className="flex flex-wrap justify-end gap-2"
          >
            <input type="hidden" name="draftId" value={draft.id} />
            <button
              type="button"
              onClick={() => setDiscardOpen(false)}
              className={btn.secondary}
            >
              {t("common.cancel")}
            </button>
            <SubmitButton variant="danger">
              <Trash2 aria-hidden />
              {t("duties.draft.discard")}
            </SubmitButton>
          </ActionForm>
        </Dialog>
      )}
    </div>
  );
}

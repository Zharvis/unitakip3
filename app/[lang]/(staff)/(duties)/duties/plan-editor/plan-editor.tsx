"use client";

import Link from "next/link";
import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import { LayoutList, LoaderCircle, Save } from "lucide-react";
import { DateField, TimeField } from "@/components/date-time-inputs";
import { Badge, Card, Notice, btn, label } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import type { ActionState } from "@/lib/action";
import { callAction } from "@/lib/call-action";
import { BREAKPOINT, useMediaQuery } from "@/lib/device";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import type { Message } from "@/lib/i18n/core";
import { localDayKey } from "@/lib/time";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import { replaceStudentDuties } from "@/modules/duties/pending-draft-edits";
import { stepRowIndex } from "@/modules/duties/picker-keys";
import {
  DUTY_PLAN_TITLE_MAX,
  assignableCopy,
  diffPlanVersions,
  editedPublishedAt,
  formatRoundTitle,
  type DutyAssignment,
  type DutyPlanMeta,
  type DutyPlanStudent,
  type PlanEditorValues,
  type PlanVersion,
  type PublishedRound,
} from "@/modules/duties/plans-model";
import {
  cellMatchesHighlight,
  type RoundMatrixCell,
  type RoundMatrixRow,
} from "@/modules/duties/workspace-model";
import { CoveragePanel } from "../coverage-panel";
import { DraftCellPicker } from "../draft/draft-cell-picker";
import { DutiesDrawer } from "../duties-drawer";
import { DutiesToolbar } from "../duties-toolbar";
import { HighlightBanner } from "../highlight-banner";
import { RoundMatrix } from "../round-matrix";
import { useDutiesWorkspace } from "../use-duties-workspace";
import { PlanChangeDialog } from "./plan-change-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";

/**
 * Editor for a published-style Duty plan whose changes stay local until saved (ADR 0014): recording
 * a past round (Ticket #246) or editing a published plan (`edit`, Ticket #247). Unlike the shared
 * draft's live autosave, every pick only changes this page's copy; Save hands the whole plan to
 * `onSave` (a Server Action) in one step.
 *
 * It reuses the draft's Round matrix, Duty picker and Coverage panel: the plan being edited is the
 * matrix's editable (`draft`) column, labelled `columnLabel`. Only active Students and active Duty
 * types can be picked; starting from a copy of a published plan leaves out the rest.
 *
 * In edit mode there is no "Start from"; the plan's existing assignments of inactive Students and
 * retired Duty types stay and can be removed in the picker. Save opens a confirmation popup listing
 * the changes (`diffPlanVersions` against `edit.original`) and is disabled while nothing changed.
 * The active plan's publish time (Ticket #248) is shown read-only: it cannot change.
 */
export function PlanEditor({
  rounds,
  dutyTypes,
  students,
  groups,
  initial,
  columnLabel,
  saveLabel,
  cancelHref,
  onSave,
  edit,
}: {
  rounds: readonly PublishedRound[];
  /** Full Duty type catalog (active + retired); the picker offers active ones only. */
  dutyTypes: readonly DutyType[];
  students: readonly DutyPlanStudent[];
  groups: readonly { id: number; publicId: string; name: string; kind: GroupKind; color: string | null }[];
  initial: PlanEditorValues;
  columnLabel: string;
  saveLabel: string;
  cancelHref: string;
  onSave: (values: PlanEditorValues) => Promise<ActionState>;
  /** Editing a saved plan: the plan as loaded, whether it is the active plan or a Planned round (ADR 0018). */
  edit?: { original: PlanVersion & { publishedAt: string }; isActivePlan: boolean; isPlanned?: boolean };
}) {
  const { t, f } = useI18n();
  const isDesktop = useMediaQuery(BREAKPOINT.lg);

  const [title, setTitle] = useState(initial.title);
  const [day, setDay] = useState(initial.day);
  const [time, setTime] = useState(initial.time);
  const [assignments, setAssignments] = useState<readonly DutyAssignment[]>(initial.assignments);
  const [copyFrom, setCopyFrom] = useState("");
  const [error, setError] = useState<Message | null>(null);
  const [saving, startSaving] = useTransition();
  const [confirming, setConfirming] = useState(false);

  const [coverageDrawerOpen, setCoverageDrawerOpen] = useState(false);
  const [pickerStudentId, setPickerStudentId] = useState<number | null>(null);
  const [pickerAnchorEl, setPickerAnchorEl] = useState<HTMLElement | null>(null);
  const cellButtonRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  // The plan being edited, shown as the matrix's editable column.
  const editedPlan = useMemo<DutyPlanMeta>(
    () => ({
      id: 0,
      publicId: "",
      status: "draft",
      title: title.trim() || null,
      publishedAt: null,
      publishedBy: null,
      publishedByName: null,
      createdAt: "",
      updatedAt: "",
    }),
    [title],
  );
  const editedColumn = useMemo(() => ({ plan: editedPlan, assignments }), [editedPlan, assignments]);

  const ws = useDutiesWorkspace({ rounds, draft: editedColumn, dutyTypes, students, groupBy: groups });
  const fullName = ws.localeBundle.formatFullName;

  const dutyIdsByStudent = useMemo(() => {
    const map = new Map<number, number[]>();
    for (const a of assignments) {
      const list = map.get(a.studentId);
      if (list) list.push(a.dutyTypeId);
      else map.set(a.studentId, [a.dutyTypeId]);
    }
    return map;
  }, [assignments]);

  const assignedStudentCount = dutyIdsByStudent.size;

  // Edit mode: what saving would change, with the Students in name order.
  const change = useMemo(() => {
    if (!edit || day === "" || time === "") return null;
    const byName = [...students].sort((a, b) => ws.localeBundle.compare(fullName(a), fullName(b)));
    return diffPlanVersions(
      edit.original,
      { title, publishedAt: editedPublishedAt(edit.original.publishedAt, day, time), assignments },
      { isActivePlan: edit.isActivePlan, dutyTypes, students: byName },
    );
  }, [edit, day, time, title, assignments, students, dutyTypes, ws.localeBundle, fullName]);

  const canSave =
    day !== "" && time !== "" && !saving && (edit ? change !== null && !change.unchanged : assignedStudentCount > 0);

  const activePickerRowIndex = useMemo(
    () => (pickerStudentId === null ? -1 : ws.matrix.rows.findIndex((r) => r.student.id === pickerStudentId)),
    [ws.matrix.rows, pickerStudentId],
  );
  const activePickerRow = activePickerRowIndex >= 0 ? ws.matrix.rows[activePickerRowIndex] : null;

  const openPickerFor = useCallback((studentId: number, explicitEl?: HTMLElement | null) => {
    const el = explicitEl ?? cellButtonRefs.current.get(studentId) ?? null;
    el?.scrollIntoView({ block: "nearest" });
    setPickerStudentId(studentId);
    setPickerAnchorEl(el);
  }, []);

  const closePicker = useCallback(
    (restoreFocus = false) => {
      const closingId = pickerStudentId;
      setPickerStudentId(null);
      setPickerAnchorEl(null);
      if (restoreFocus && closingId !== null) {
        window.requestAnimationFrame(() => cellButtonRefs.current.get(closingId)?.focus());
      }
    },
    [pickerStudentId],
  );

  // Only active Students can be picked, so stepping skips the inactive rows "Show inactive" lists.
  const nextEditableRow = useCallback(
    (fromIndex: number, delta: 1 | -1): number | null => {
      let idx: number | null = fromIndex;
      for (let n = 0; n < ws.matrix.rows.length; n += 1) {
        idx = stepRowIndex(idx, ws.matrix.rows.length, delta);
        if (idx === null) return null;
        if (ws.matrix.rows[idx].student.isActive) return idx;
      }
      return null;
    },
    [ws.matrix.rows],
  );

  const handleStepRow = useCallback(
    (delta: 1 | -1) => {
      const nextIdx = activePickerRowIndex < 0 ? null : nextEditableRow(activePickerRowIndex, delta);
      if (nextIdx === null) closePicker(true);
      else openPickerFor(ws.matrix.rows[nextIdx].student.id);
    },
    [activePickerRowIndex, nextEditableRow, closePicker, openPickerFor, ws.matrix.rows],
  );

  const handlePickerSave = useCallback(
    (dutyTypeIds: readonly number[], options: { advanceRow?: 1 | -1; close?: boolean }) => {
      if (!activePickerRow) return;
      const nextIdx = options.advanceRow ? nextEditableRow(activePickerRowIndex, options.advanceRow) : null;
      setAssignments((current) => replaceStudentDuties(current, activePickerRow.student.id, dutyTypeIds));
      setError(null);
      if (options.advanceRow) {
        if (nextIdx !== null) openPickerFor(ws.matrix.rows[nextIdx].student.id);
        else closePicker(true);
      } else if (options.close) {
        closePicker(true);
      }
    },
    [activePickerRow, activePickerRowIndex, nextEditableRow, openPickerFor, closePicker, ws.matrix.rows],
  );

  const handleCopyFrom = (value: string) => {
    setCopyFrom(value);
    const round = rounds.find((r) => String(r.plan.id) === value);
    setAssignments(round ? assignableCopy(round.assignments, students, dutyTypes) : []);
    closePicker(false);
  };

  const handleSave = () => {
    if (!canSave) return;
    setError(null);
    if (edit && !confirming) {
      setConfirming(true);
      return;
    }
    startSaving(async () => {
      const res = await callAction(() => onSave({ title, day, time, assignments: [...assignments] }));
      if (res?.error) setError(res.error);
    });
  };

  const renderEditedCell = (row: RoundMatrixRow, cell: RoundMatrixCell, rowIndex: number) => {
    const studentId = row.student.id;
    // An inactive Student is read-only, except to remove what an edited plan already gives them.
    if (!row.student.isActive && !(edit && dutyIdsByStudent.has(studentId))) {
      return <span className="inline-flex min-h-8 items-center justify-center px-2 text-xs text-faint">{cell.displayText}</span>;
    }
    const isOpen = pickerStudentId === studentId;
    const isMatched = cellMatchesHighlight(cell, ws.highlightedDutyTypeId);
    const isDimmed = ws.highlightedDutyTypeId !== null && !isMatched;
    const dutiesSummary = cell.isEmpty
      ? t("duties.matrix.unassignedCell")
      : cell.duties.map((d) => `${d.code} (${d.name})`).join(", ");

    return (
      <Button
        ref={(el) => {
          if (el) cellButtonRefs.current.set(studentId, el);
          else cellButtonRefs.current.delete(studentId);
        }}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={t("duties.draft.editCellLabel", { student: fullName(row.student), duties: dutiesSummary })}
        data-tip={dutiesSummary}
        onClick={(e) => {
          if (isOpen) closePicker(false);
          else openPickerFor(studentId, e.currentTarget);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const nextIdx = nextEditableRow(rowIndex, e.key === "ArrowDown" ? 1 : -1);
            if (nextIdx !== null) cellButtonRefs.current.get(ws.matrix.rows[nextIdx].student.id)?.focus();
          }
        }}
        className={`inline-flex min-h-8 w-full min-w-[4.5rem] cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1 text-xs leading-tight whitespace-nowrap transition-all ${
          isOpen
            ? "bg-pine-soft font-bold text-pine shadow-[var(--shadow-lift)]"
            : isMatched
              ? "bg-pine-soft font-bold text-pine"
              : cell.isEmpty
                ? "text-faint hover:bg-surface hover:text-ink hover:shadow-[var(--shadow-card)]"
                : "bg-surface/85 font-bold text-ink-strong shadow-[var(--shadow-card)] hover:bg-surface hover:shadow-[var(--shadow-lift)]"
        } ${isDimmed && !isOpen ? "opacity-40" : ""}`}
      >
        <span>{cell.displayText}</span>
      </Button>
    );
  };

  const today = localDayKey(new Date());
  const copyFromItems = [
    { value: "", label: t("duties.planEditor.startEmpty") },
    ...rounds.toReversed().map((r) => ({
      value: String(r.plan.id),
      label: formatRoundTitle(r.plan, r.roundNumber, f.date, f.number),
    })),
  ];

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <Field className="flex-1 sm:max-w-sm">
              <FieldLabel>{t("duties.draft.planTitle")}</FieldLabel>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={DUTY_PLAN_TITLE_MAX}
                placeholder={t("duties.draft.planTitlePlaceholder")}
              />
            </Field>
            {edit?.isActivePlan ? (
              // The active plan's publish time records when Students received it: shown, never edited.
              <div className={label}>
                {t("duties.planEditor.publishedAt")}
                <span className="inline-flex min-h-10 items-center text-sm font-normal text-ink">
                  {f.dateTime(edit.original.publishedAt)}
                </span>
              </div>
            ) : (
              <div className={label}>
                {t("duties.planEditor.publishedAt")}
                <span className="inline-flex gap-1.5">
                  <DateField
                    defaultValue={initial.day}
                    onValueChange={(v) => setDay(v ?? "")}
                    {...(edit?.isPlanned ? { min: today } : { max: today })}
                    required
                    aria-label={t("duties.planEditor.publishDate")}
                  />
                  <TimeField
                    defaultValue={initial.time}
                    onValueChange={(v) => setTime(v ?? "")}
                    required
                    aria-label={t("duties.planEditor.publishTime")}
                  />
                </span>
              </div>
            )}
            {!edit && (
              <Field>
                <FieldLabel>{t("duties.planEditor.startFrom")}</FieldLabel>
                <Select items={copyFromItems} value={copyFrom} onValueChange={(next) => handleCopyFrom(next ?? "")}>
                  <SelectTrigger />
                  <SelectContent>
                    {copyFromItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
          </div>
          <p className="text-xs text-mute">
            {edit?.isActivePlan
              ? t("duties.planEdit.publishTimeLocked")
              : edit?.isPlanned
                ? t("duties.planned.autoNote")
                : t("duties.planEditor.publishTimeHint")}{" "}
            {edit ? t("duties.planEdit.keptHint") : t("duties.planEditor.copyHint")}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap items-center gap-2">
              <Badge tone={assignedStudentCount > 0 ? "pine" : "neutral"}>
                {t("duties.planEditor.assignedCount", { count: assignedStudentCount })}
              </Badge>
              {change?.unchanged && <span className="text-xs text-mute">{t("duties.planEdit.noChanges")}</span>}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Link href={cancelHref} className={btn.secondary}>
                {t("common.cancel")}
              </Link>
              <Button disabled={!canSave} onClick={handleSave} variant="primary">
                {saving && !confirming ? (
                  <LoaderCircle className="motion-safe:animate-spin" aria-hidden />
                ) : (
                  <Save aria-hidden />
                )}
                {saveLabel}
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {error && !confirming && <Notice tone="danger">{t.message(error)}</Notice>}

      {confirming && change && (
        <PlanChangeDialog
          change={change}
          renumbers={!edit?.isPlanned}
          students={students}
          dutyTypes={dutyTypes}
          formatFullName={fullName}
          saving={saving}
          error={error}
          onConfirm={handleSave}
          onClose={() => {
            setConfirming(false);
            setError(null);
          }}
        />
      )}

      <DutiesToolbar
        groups={groups}
        groupId={ws.groupId}
        onGroupChange={ws.setGroupId}
        search={ws.search}
        onSearchChange={ws.setSearch}
        unassignedOnly={ws.unassignedOnly}
        onUnassignedOnlyChange={ws.setUnassignedOnly}
        showInactive={ws.showInactive}
        onShowInactiveChange={ws.setShowInactive}
        actions={
          !isDesktop && (
            <Button
              onClick={() => setCoverageDrawerOpen(true)}
              aria-expanded={coverageDrawerOpen}
              variant="secondary"
            >
              <LayoutList aria-hidden />
              <span>{t("duties.coverage.openButton")}</span>
              {ws.coverage.unassignedCount > 0 && <Badge tone="warn">{f.number(ws.coverage.unassignedCount)}</Badge>}
            </Button>
          )
        }
      />

      {ws.highlightedDuty && <HighlightBanner duty={ws.highlightedDuty} onClear={ws.clearHighlight} />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_17.5rem] lg:items-start">
        <div className="min-w-0">
          <RoundMatrix
            matrix={ws.matrix}
            highlightedDutyTypeId={ws.highlightedDutyTypeId}
            window={ws.roundWindow}
            onWindowChange={ws.setRoundWindow}
            renderDraftCell={renderEditedCell}
            draftLabel={columnLabel}
          />
        </div>

        {isDesktop && (
          <aside
            aria-label={t("duties.coverage.title")}
            className="flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-room)] bg-surface shadow-[var(--shadow-card)] lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)]"
          >
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h2 className="text-sm font-bold text-ink-strong">{t("duties.coverage.title")}</h2>
              {ws.coverage.unassignedCount > 0 && <Badge tone="warn">{f.number(ws.coverage.unassignedCount)}</Badge>}
            </header>
            <ScrollArea className="flex-1" contentClassName="p-3">
              <CoveragePanel
                coverage={ws.coverage}
                highlightedDutyTypeId={ws.highlightedDutyTypeId}
                onToggleHighlight={ws.toggleHighlight}
                onClearHighlight={ws.clearHighlight}
                compact
              />
            </ScrollArea>
          </aside>
        )}
      </div>

      {activePickerRow && (
        <DraftCellPicker
          student={activePickerRow.student}
          position={{ index: activePickerRowIndex, total: ws.matrix.rows.length }}
          currentDutyIds={dutyIdsByStudent.get(activePickerRow.student.id) ?? []}
          dutyTypes={dutyTypes}
          coverage={ws.coverage}
          fairnessMap={ws.fairnessMap}
          anchorEl={pickerAnchorEl}
          onSave={handlePickerSave}
          onStepRow={handleStepRow}
          onClose={closePicker}
          inactiveNote={edit ? t("duties.planEdit.pickerInactiveNote") : undefined}
        />
      )}

      {coverageDrawerOpen && !isDesktop && (
        <DutiesDrawer title={t("duties.coverage.title")} onClose={() => setCoverageDrawerOpen(false)}>
          <CoveragePanel
            coverage={ws.coverage}
            highlightedDutyTypeId={ws.highlightedDutyTypeId}
            onToggleHighlight={ws.toggleHighlight}
            onClearHighlight={ws.clearHighlight}
          />
        </DutiesDrawer>
      )}
    </div>
  );
}

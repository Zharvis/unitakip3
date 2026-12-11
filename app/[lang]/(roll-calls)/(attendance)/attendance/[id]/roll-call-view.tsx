"use client";

import { useEffect, useId, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calendar, Check, ChevronDown, ChevronRight, Copy, Filter, MessageSquareText, Plus, Trash2, UserPlus } from "lucide-react";
import type { ActionState } from "@/lib/action";
import type { GroupKind } from "@/lib/group-kind";
import { groupSections } from "@/lib/group-sections";
import { useI18n } from "@/lib/i18n/client";
import { localDayKey } from "@/lib/time";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DateInput } from "@/components/date-time-inputs";
import { Dialog } from "@/components/dialog";
import { Toast, type ToastState } from "@/components/toast";
import { Badge, Card, Dot, Empty, btn, input, label } from "@/components/ui";
import { BlockLine } from "@/modules/attendance/components/block-line";
import { MarkIcon } from "@/modules/attendance/components/mark-icon";
import { StudentChecklist, type ChecklistGroup, type ChecklistStudent } from "@/modules/attendance/components/student-checklist";
import { guardUntitledLeave } from "@/modules/attendance/leave-guard";
import { NOTE_MAX, isPinnedMark, nextMark, nextOtherMark, otherMarksButton, progress } from "@/modules/attendance/marking";
import { ROLL_CALL_REFRESH_MS, pollWhileVisible } from "@/modules/attendance/poll";
import { replaceRollCallDay } from "@/modules/attendance/roll-call-date";
import type { MarkKey } from "@/modules/attendance/lists";
import type { RollCall, RollCallStudent, Scope } from "@/modules/attendance/roll-calls";
import {
  addStudents,
  copyRollCall,
  deleteRollCall,
  removeStudent,
  saveRollCall,
  scopeStudentIds,
  setMark,
  setNote,
  setRollCallDate,
  setRollCallTitle,
  updateRollCallStudents,
} from "../actions";

type TitleOption = { id: number; name: string; retiredAt: string | null };
type Mark = { id: number; key: MarkKey | null; name: string; code: string; color: string; retiredAt: string | null };
type GroupOption = { id: number; name: string; color: string | null; kind: GroupKind };
type LocationOption = { id: number; name: string };
type Patch = { markId?: number | null; note?: string | null; removed?: true };
type Row = RollCallStudent & { name: string; removed?: true };
type ScopeChoice = { kind: "everyone" | "selection" } | { kind: "group" | "club" | "location"; id: number | null };

const SCOPES = ["everyone", "group", "club", "location", "selection"] as const;

const PICK_LABEL = {
  group: "attendance.start.pickGroup",
  club: "attendance.start.pickClub",
  location: "attendance.start.pickLocation",
} as const;

const chip =
  "inline-flex min-h-10 cursor-pointer items-center rounded-full px-4 text-sm font-semibold shadow-[var(--shadow-card)] transition-[background-color,color,box-shadow] hover:shadow-[var(--shadow-lift)]";
const chipOn = "bg-pine text-on-pine";
const chipOff = "bg-surface text-ink";

/**
 * Taking a Roll call on a phone: a sticky header with a title dropdown, a Filter button to limit
 * students, progress and Save, then one row per student under a heading per Group (Groups A–Z,
 * then "No group", each section's students A–Z). Leaving an open Roll call with no title warns
 * before navigating away. `readOnly` shows the same Roll call without any control: its title,
 * progress and each student's mark and note. A saved one can be copied into a new open one with
 * the same students and marks (no title), for Roll calls taken back to back.
 */
export function RollCallView({
  rollCall,
  titles,
  marks,
  groups,
  allGroups,
  locations,
  candidates,
  addable,
  viewerId,
  readOnly = false,
  staff = true,
}: {
  rollCall: RollCall;
  /** Every Roll call title in list order, retired ones included (old Roll calls may have one). */
  titles: readonly TitleOption[];
  /** Every mark in list order, retired ones included (old rows may have one). */
  marks: readonly Mark[];
  /** Every Group (Clubs excluded), for subdividing the student list and checklist. */
  groups: readonly ChecklistGroup[];
  /** Every Group and Club, for the student filter dialog. */
  allGroups: readonly GroupOption[];
  /** Every Location, in the board's order, for the student filter dialog. */
  locations: readonly LocationOption[];
  /** Every active Student, for the student filter dialog. */
  candidates: readonly ChecklistStudent[];
  /** Active students not in the Roll call. */
  addable: readonly ChecklistStudent[];
  viewerId: string;
  /** Shows the Roll call without changing anything (a Roll call taker reading one). */
  readOnly?: boolean;
  /**
   * Whether the viewer is staff. A Roll call taker (ADR 0008) gets no delete, no Location scope
   * and no link to a student's attendance history.
   */
  staff?: boolean;
}) {
  const { t, f } = useI18n();
  const [, startTransition] = useTransition();
  const [toast, setToast] = useState<ToastState | null>(null);
  const [sheet, setSheet] = useState<number | null>(null);
  const [filtering, setFiltering] = useState(false);
  const [editingDate, setEditingDate] = useState(false);
  const [titleError, setTitleError] = useState(false);
  const [pendingLeaveHref, setPendingLeaveHref] = useState<string | null>(null);
  const [bypassGuard, setBypassGuard] = useState(false);
  const [discarding, startDiscard] = useTransition();
  const [copying, startCopy] = useTransition();
  const titleSelectRef = useRef<HTMLSelectElement>(null);
  const titleSelectId = useId();
  const titleErrorId = useId();
  const router = useRouter();

  // No Realtime: fetch the rows again while the page is visible (never while hidden).
  useEffect(() => pollWhileVisible(document, () => router.refresh(), ROLL_CALL_REFRESH_MS), [router]);

  const [optimisticTitleId, setOptimisticTitleId] = useOptimistic(rollCall.titleId, (_prev: number | null, next: number | null) => next);
  const [optimisticStartedAt, setOptimisticStartedAt] = useOptimistic(rollCall.startedAt, (_prev: string, next: string) => next);
  const named = useMemo<Row[]>(
    () => rollCall.students.map((s) => ({ ...s, name: t("common.fullName", { first: s.firstName, last: s.lastName }) })),
    [rollCall.students, t],
  );
  const [rows, apply] = useOptimistic(named, (state: Row[], { studentId, patch }: { studentId: number; patch: Patch }) =>
    state.map((r) =>
      r.studentId === studentId
        ? {
            ...r,
            ...patch,
            // Changing the mark makes it the viewer's own (no longer a Prefilled mark).
            prefilled: patch.markId === undefined ? r.prefilled : false,
            markedById: viewerId,
            markedAt: new Date().toISOString(),
          }
        : r,
    ),
  );
  const shown = rows.filter((r) => !r.removed);
  const sections = groupSections(shown, groups, f.compare);
  const headed = sections.some((s) => s.group);
  const activeTitles = titles.filter((tt) => tt.retiredAt === null);
  const currentTitle = titles.find((tt) => tt.id === optimisticTitleId) ?? null;
  const selectableTitles =
    currentTitle && currentTitle.retiredAt !== null ? [...activeTitles, currentTitle] : activeTitles;
  const activeMarks = marks.filter((m) => m.retiredAt === null);
  const markOf = (id: number | null) => marks.find((m) => m.id === id) ?? null;
  const pinnedMarks = activeMarks.filter(isPinnedMark);
  const stats = progress(shown, marks);

  // Warn before leaving when an open Roll call still has no title selected.
  const shouldGuardLeave = !readOnly && rollCall.status === "open" && optimisticTitleId === null && !bypassGuard;
  useEffect(() => {
    if (!shouldGuardLeave) return;
    return guardUntitledLeave(window, document, (href) => setPendingLeaveHref(href));
  }, [shouldGuardLeave]);

  const failed = (res: ActionState) => {
    if (!res?.error) return;
    const text = t.message(res.error);
    setToast((prev) => ({ id: (prev?.id ?? 0) + 1, tone: "error", text }));
  };
  const change = (studentId: number, patch: Patch, call: () => Promise<ActionState>) =>
    startTransition(async () => {
      apply({ studentId, patch });
      failed(await call());
    });
  const mark = (studentId: number, markId: number | null) => change(studentId, { markId }, () => setMark(rollCall.id, studentId, markId));

  const onTitleChange = (value: string) => {
    const nextId = value ? Number(value) : null;
    if (nextId !== null) setTitleError(false);
    startTransition(async () => {
      setOptimisticTitleId(nextId);
      failed(await setRollCallTitle(rollCall.id, nextId));
    });
  };

  const onSave = () => {
    if (optimisticTitleId === null) {
      setTitleError(true);
      titleSelectRef.current?.focus();
      return;
    }
    startTransition(async () => failed(await saveRollCall(rollCall.id)));
  };

  const onStayFromLeaveDialog = () => {
    setPendingLeaveHref(null);
    // Focus after dialog closes so the user can pick a title right away.
    setTimeout(() => titleSelectRef.current?.focus(), 0);
  };

  const onLeaveAnyway = () => {
    const href = pendingLeaveHref;
    setBypassGuard(true);
    setPendingLeaveHref(null);
    if (href) router.push(href);
  };

  const onDiscardAndLeave = () => {
    const href = pendingLeaveHref ?? "/attendance";
    setBypassGuard(true);
    startDiscard(async () => {
      const res = await deleteRollCall(rollCall.id, href);
      if (res?.error) {
        setBypassGuard(false);
        setPendingLeaveHref(null);
        failed(res);
      }
    });
  };

  const sheetRow = shown.find((r) => r.studentId === sheet) ?? null;
  const scopeLine = t(`attendance.take.scope.${rollCall.scope.kind}`, { name: rollCall.scope.label ?? "" });
  const isFiltered = rollCall.scope.kind !== "everyone";

  return (
    <div className="flex flex-col gap-4">
      <header className="sticky top-14 z-20 -mx-4 flex flex-col gap-2 bg-ground/95 px-4 py-3 backdrop-blur-md sm:mx-0 sm:rounded-[var(--radius-room)] sm:bg-surface sm:shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-start gap-2 sm:flex-nowrap sm:gap-3">
          <div className="min-w-0 flex-1 basis-48">
            {!readOnly && (
              <label htmlFor={titleSelectId} className="sr-only">
                {t("attendance.start.titleStep")}
              </label>
            )}
            {readOnly ? (
              <h1 className={`truncate text-base font-bold ${currentTitle ? "" : "text-mute"}`}>
                {currentTitle?.name ?? t("attendance.untitled")}
              </h1>
            ) : selectableTitles.length === 0 ? (
              <p className="text-sm font-semibold text-warn">{t("attendance.start.noTitles")}</p>
            ) : (
              <select
                ref={titleSelectRef}
                id={titleSelectId}
                name="title"
                value={optimisticTitleId ?? ""}
                onChange={(e) => onTitleChange(e.target.value)}
                required
                aria-invalid={titleError ? "true" : "false"}
                aria-describedby={titleError ? titleErrorId : undefined}
                className={`${input} w-full max-w-sm text-base font-bold`}
              >
                {optimisticTitleId === null && (
                  <option value="" disabled>
                    {t("attendance.take.chooseTitle")}
                  </option>
                )}
                {selectableTitles.map((tt) => (
                  <option key={tt.id} value={tt.id}>
                    {tt.retiredAt === null ? tt.name : t("attendance.overview.retiredTitle", { name: tt.name })}
                  </option>
                ))}
              </select>
            )}
            {titleError && (
              <p id={titleErrorId} role="alert" className="mt-1 text-xs font-semibold text-danger">
                {t("attendance.errors.pickTitle")}
              </p>
            )}
            <p className="mt-1 flex flex-wrap items-center gap-x-1 text-xs text-mute">
              {!readOnly && staff ? (
                <button
                  type="button"
                  onClick={() => setEditingDate(true)}
                  title={t("attendance.take.changeDate")}
                  aria-haspopup="dialog"
                  className="-ms-1 inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 underline decoration-line underline-offset-4 hover:bg-surface-hover hover:text-pine hover:decoration-current"
                >
                  <Calendar aria-hidden className="size-3.5 shrink-0" />
                  <span>{f.dateTime(optimisticStartedAt)}</span>
                </button>
              ) : (
                <span>{f.dateTime(rollCall.startedAt)}</span>
              )}
              <span aria-hidden>·</span>
              <span>{scopeLine}</span>
              {rollCall.startedBy && (
                <>
                  <span aria-hidden>·</span>
                  <span>{t("attendance.overview.startedBy", { name: rollCall.startedBy })}</span>
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!readOnly && (
              <button
                type="button"
                onClick={() => setFiltering(true)}
                aria-label={t("attendance.take.filterStudents")}
                title={t("attendance.take.filterStudents")}
                aria-haspopup="dialog"
                className={`${btn.secondary} !px-2.5 ${isFiltered ? "!text-pine ring-1 ring-pine/30" : ""}`}
              >
                <Filter aria-hidden />
              </button>
            )}
            {rollCall.status !== "open" ? (
              <>
                <Badge>{t("attendance.take.savedAt", { time: f.dateTime(rollCall.savedAt!) })}</Badge>
                <button
                  type="button"
                  className={btn.secondary}
                  title={t("attendance.take.copyHint")}
                  disabled={copying}
                  onClick={() => startCopy(async () => failed(await copyRollCall(rollCall.id)))}
                >
                  <Copy aria-hidden />
                  {t("attendance.take.copy")}
                </button>
              </>
            ) : readOnly ? (
              <Badge tone="amber">{t("attendance.status.open")}</Badge>
            ) : (
              <button type="button" className={btn.primary} onClick={onSave}>
                <Check aria-hidden />
                {t("attendance.take.save")}
              </button>
            )}
          </div>
        </div>
        <p className="text-sm font-semibold" aria-live="polite">
          {t("attendance.take.markedOf", { marked: stats.marked, total: stats.total })}
        </p>
        <div className="flex h-2 overflow-hidden rounded-full bg-sunken" aria-hidden>
          {stats.perMark.map(({ markId, count }) => (
            <span
              key={markId}
              className="mark-bar h-full transition-[width] duration-200 motion-reduce:transition-none"
              style={
                {
                  width: `${(count / stats.total) * 100}%`,
                  "--c": markOf(markId)?.color ?? undefined,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      </header>

      <Card>
        {shown.length === 0 ? (
          <Empty>{t("attendance.take.empty")}</Empty>
        ) : (
          <div className="flex flex-col gap-4">
            {sections.map(({ group, students }) => {
              const heading = group?.name ?? t("students.groups.noGroup");
              return (
                <section key={group?.id ?? "none"} aria-label={headed ? heading : undefined}>
                  {headed && (
                    <h2 className="flex items-center gap-1.5 px-1 pb-1.5 text-xs font-bold text-mute">
                      {group && <Dot color={group.color} />}
                      <span className="truncate">{heading}</span>
                      <span className="text-faint">{f.number(students.length)}</span>
                    </h2>
                  )}
                  <ul className="-my-1 flex flex-col divide-y divide-line">
                    {students.map((r) => {
                      const current = markOf(r.markId);
                      if (readOnly) return <ReadOnlyRow key={r.studentId} row={r} mark={current} staff={staff} />;
                      // ✓ and ✗ toggle; the other-marks button steps through the rest (a retired one
                      // still on the row shows on it).
                      const other = otherMarksButton(r.markId, marks);
                      return (
                        <li key={r.studentId} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5">
                          <button
                            type="button"
                            onClick={() => mark(r.studentId, nextMark(r.markId, marks))}
                            aria-label={t("attendance.take.cycle", { name: r.name, mark: current?.name ?? t("attendance.take.unmarked") })}
                            className="flex min-h-11 min-w-0 flex-1 basis-40 flex-col justify-center rounded-[0.5rem] px-1 text-start hover:bg-surface-hover"
                          >
                            <span className="truncate text-sm font-semibold">{r.name}</span>
                            {r.block && <BlockLine block={r.block} />}
                            {r.note && <span className="truncate text-xs text-mute">{r.note}</span>}
                            {r.markedAt && r.markedById !== viewerId && (
                              <span className="truncate text-xs text-mute">{markedLine(t, r, staff, f.time(r.markedAt))}</span>
                            )}
                          </button>
                          <div className="flex items-center gap-1">
                            {pinnedMarks.map((m) => {
                              const on = r.markId === m.id;
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  aria-pressed={on}
                                  aria-label={m.name}
                                  title={m.name}
                                  onClick={() => mark(r.studentId, on ? null : m.id)}
                                  className={`inline-flex size-10 items-center justify-center rounded-full transition-colors ${
                                    on ? "mark-pill-on" : "mark-pill"
                                  }`}
                                  style={{ "--c": m.color } as React.CSSProperties}
                                >
                                  <MarkIcon mark={m} />
                                </button>
                              );
                            })}
                            {other.mark && (
                              <button
                                type="button"
                                aria-pressed={other.on}
                                aria-label={t(other.on ? "attendance.take.otherHeld" : "attendance.take.otherGives", {
                                  mark: other.mark.name,
                                })}
                                title={other.mark.name}
                                onClick={() => mark(r.studentId, nextOtherMark(r.markId, marks))}
                                className={`inline-flex size-10 items-center justify-center rounded-full transition-colors ${
                                  other.on ? "mark-pill-on" : "mark-pill-off"
                                }`}
                                style={other.on ? ({ "--c": other.mark.color } as React.CSSProperties) : undefined}
                              >
                                <MarkIcon mark={other.mark} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSheet(r.studentId)}
                              title={t("attendance.take.note")}
                              aria-label={`${t("attendance.take.note")}: ${r.name}`}
                              className={`${btn.ghostIcon} min-h-10 ${r.note ? "!text-pine" : ""}`}
                            >
                              <MessageSquareText aria-hidden />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </Card>

      {!readOnly && <AddStudents rollCallId={rollCall.id} addable={addable} groups={groups} />}

      {!readOnly && staff && (
        <button
          type="button"
          className={`${btn.danger} self-start`}
          onClick={() => {
            if (!window.confirm(t("attendance.take.deleteConfirm"))) return;
            setBypassGuard(true);
            startTransition(async () => {
              const res = await deleteRollCall(rollCall.id);
              if (res?.error) {
                setBypassGuard(false);
                failed(res);
              }
            });
          }}
        >
          <Trash2 aria-hidden />
          {t("attendance.take.delete")}
        </button>
      )}

      {filtering && (
        <StudentFilterDialog
          rollCallId={rollCall.id}
          initialScopeKind={rollCall.scope.kind}
          initialSelected={shown.map((s) => s.studentId)}
          groups={allGroups}
          locations={locations}
          byLocation={staff}
          candidates={candidates}
          onClose={() => setFiltering(false)}
          onError={failed}
        />
      )}

      {editingDate && !readOnly && staff && (
        <ChangeDateDialog
          rollCallId={rollCall.id}
          startedAt={optimisticStartedAt}
          onOptimisticChange={setOptimisticStartedAt}
          onClose={() => setEditingDate(false)}
          onError={failed}
        />
      )}

      {pendingLeaveHref !== null && (
        <Dialog title={t("attendance.take.untitledLeaveTitle")} onClose={() => setPendingLeaveHref(null)}>
          <p className="text-sm text-mute">{t("attendance.take.untitledLeaveBody")}</p>
          <div className="flex flex-wrap justify-end gap-2">
            {staff && (
              <button type="button" className={btn.danger} disabled={discarding} onClick={onDiscardAndLeave}>
                <Trash2 aria-hidden />
                {t("attendance.take.discardRollCall")}
              </button>
            )}
            <button type="button" className={btn.secondary} disabled={discarding} onClick={onLeaveAnyway}>
              {t("attendance.take.leaveAnyway")}
            </button>
            <button type="button" data-autofocus className={btn.primary} disabled={discarding} onClick={onStayFromLeaveDialog}>
              {t("attendance.take.stay")}
            </button>
          </div>
        </Dialog>
      )}

      {sheetRow && (
        <NoteSheet
          row={sheetRow}
          marks={activeMarks}
          historyLink={staff}
          staff={staff}
          onMark={(markId) => mark(sheetRow.studentId, markId)}
          onNote={(note) => change(sheetRow.studentId, { note: note.trim() || null }, () => setNote(rollCall.id, sheetRow.studentId, note))}
          onRemove={() => {
            const studentId = sheetRow.studentId;
            setSheet(null);
            change(studentId, { removed: true }, () => removeStudent(rollCall.id, studentId));
          }}
          onClose={() => setSheet(null)}
        />
      )}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

/** Modal dialog letting Staff change a Roll call's date (keeping wall-clock time, disallowing future dates). */
function ChangeDateDialog({
  rollCallId,
  startedAt,
  onOptimisticChange,
  onClose,
  onError,
}: {
  rollCallId: number;
  startedAt: string;
  onOptimisticChange: (nextStartedAt: string) => void;
  onClose: () => void;
  onError: (res: ActionState) => void;
}) {
  const { t, f } = useI18n();
  const currentDay = localDayKey(startedAt);
  const [draftDay, setDraftDay] = useState(currentDay);
  const [saving, startSave] = useTransition();
  const today = localDayKey(new Date());
  const preview = replaceRollCallDay(startedAt, draftDay);
  const isFutureError = draftDay !== "" && !preview.ok && preview.error === "future";

  return (
    <Dialog title={t("attendance.take.changeDate")} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!preview.ok) return;
          if (draftDay === currentDay) {
            onClose();
            return;
          }
          onClose();
          startSave(async () => {
            onOptimisticChange(preview.startedAt);
            onError(await setRollCallDate(rollCallId, draftDay));
          });
        }}
      >
        <label className={label}>
          {t("attendance.take.dateLabel")}
          <DateInput
            value={draftDay}
            onValue={setDraftDay}
            max={today}
            required
            autoFocus
            className={input}
            aria-label={t("attendance.take.dateLabel")}
          />
        </label>
        <p className="text-xs text-mute">{t("attendance.take.dateHint", { time: f.time(startedAt) })}</p>
        {isFutureError && (
          <p role="alert" className="text-xs font-semibold text-danger">
            {t("attendance.errors.futureDate")}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={btn.ghost} onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button type="submit" className={btn.primary} disabled={saving || !preview.ok}>
            {t("common.save")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Who last changed a row's mark or note, and when (`time`, formatted). A Prefilled mark (ADR 0009)
 * has no person: staff read that it came from an Exception, a Roll call taker only that it was set
 * automatically (they learn nothing of another student's whereabouts, ADR 0008).
 */
function markedLine(t: ReturnType<typeof useI18n>["t"], row: Row, staff: boolean, time: string): string {
  if (row.prefilled && row.markedById === null) {
    return t(staff ? "attendance.take.prefilledFromException" : "attendance.take.prefilledAutomatically", { time });
  }
  return t("attendance.take.markedBy", { name: row.markedBy ?? "—", time });
}

/** One student in a read-only Roll call: their name, note and mark, and who marked them. */
function ReadOnlyRow({ row, mark, staff }: { row: Row; mark: Mark | null; staff: boolean }) {
  const { t, f } = useI18n();
  return (
    <li className="flex items-center gap-2 py-1.5">
      <div className="flex min-h-11 min-w-0 flex-1 flex-col justify-center px-1">
        <span className="truncate text-sm font-semibold">{row.name}</span>
        {row.note && <span className="truncate text-xs text-mute">{row.note}</span>}
        {row.markedAt && <span className="truncate text-xs text-mute">{markedLine(t, row, staff, f.time(row.markedAt))}</span>}
      </div>
      {mark ? (
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
          <span className="mark-pill-on inline-flex size-8 items-center justify-center rounded-full" style={{ "--c": mark.color } as React.CSSProperties}>
            <MarkIcon mark={mark} />
          </span>
          {mark.name}
        </span>
      ) : (
        <span className="text-sm text-mute">{t("attendance.take.unmarked")}</span>
      )}
    </li>
  );
}

/**
 * Modal dialog behind the Filter icon button: lets staff limit or change which students are in
 * the Roll call by scope (Everyone, Group, Club, Expected at a Location now, or Pick students)
 * and fine-tune via the searchable checklist.
 */
function StudentFilterDialog({
  rollCallId,
  initialScopeKind,
  initialSelected,
  groups,
  locations,
  byLocation,
  candidates,
  onClose,
  onError,
}: {
  rollCallId: number;
  initialScopeKind: Scope["kind"];
  initialSelected: readonly number[];
  groups: readonly GroupOption[];
  locations: readonly LocationOption[];
  /** Whether the Location scope is offered (staff only). */
  byLocation: boolean;
  candidates: readonly ChecklistStudent[];
  onClose: () => void;
  onError: (res: ActionState) => void;
}) {
  const { t, f } = useI18n();
  const [scope, setScope] = useState<ScopeChoice>(() =>
    initialScopeKind === "group" || initialScopeKind === "club" || initialScopeKind === "location"
      ? { kind: "selection" }
      : { kind: initialScopeKind },
  );
  const [chosen, setChosen] = useState<readonly number[]>(initialSelected);
  const [checklistKey, setChecklistKey] = useState(0);
  const [loadingScope, startLoad] = useTransition();

  const ofKind = (kind: GroupKind) => groups.filter((g) => g.kind === kind).sort((a, b) => f.compare(a.name, b.name));
  const picked = "id" in scope ? scope.id : null;
  const options = scope.kind === "location" ? locations : scope.kind === "group" || scope.kind === "club" ? ofKind(scope.kind) : [];

  const applyScopeChoice = (next: ScopeChoice) => {
    setScope(next);
    if ("id" in next && next.id === null) {
      setChosen([]);
      setChecklistKey((k) => k + 1);
      return;
    }
    const resolved: Scope = "id" in next ? { kind: next.kind, id: next.id! } : next;
    startLoad(async () => {
      const res = await scopeStudentIds(resolved);
      if (res.error) {
        onError({ error: res.error });
        return;
      }
      setChosen(res.ids ?? []);
      setChecklistKey((k) => k + 1);
    });
  };

  const pickParam = (kind: "group" | "club" | "location") => (kind === "location" ? "location" : "group");

  return (
    <Dialog title={t("attendance.take.filterStudents")} onClose={onClose} swipeToClose>
      <ActionForm action={updateRollCallStudents.bind(null, rollCallId)} onSuccess={onClose} className="flex flex-col gap-3">
        <input type="hidden" name="scope" value={scope.kind} />
        {"id" in scope && picked !== null && <input type="hidden" name={pickParam(scope.kind)} value={picked} />}

        <div role="group" aria-label={t("attendance.start.studentsStep")} className="flex flex-wrap gap-2">
          {SCOPES.filter((kind) => byLocation || kind !== "location").map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={scope.kind === kind}
              onClick={() => applyScopeChoice(kind === "everyone" || kind === "selection" ? { kind } : { kind, id: null })}
              className={`${chip} ${scope.kind === kind ? chipOn : chipOff}`}
            >
              {t(`attendance.start.scope.${kind}`)}
            </button>
          ))}
        </div>

        {"id" in scope && (
          <label className={`${label} max-w-xs`}>
            {t(PICK_LABEL[scope.kind])}
            <select
              value={picked ?? ""}
              onChange={(e) => applyScopeChoice({ kind: scope.kind, id: e.target.value ? Number(e.target.value) : null })}
              className={input}
            >
              <option value="">{t("attendance.start.choose")}</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
            {scope.kind === "location" && <span className="text-xs font-normal text-mute">{t("attendance.start.locationHint")}</span>}
          </label>
        )}

        <div className={loadingScope ? "opacity-60" : undefined} aria-busy={loadingScope}>
          <StudentChecklist key={checklistKey} students={candidates} groups={ofKind("group")} defaultChecked={chosen} />
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" className={btn.ghost} onClick={onClose}>
            {t("common.cancel")}
          </button>
          <SubmitButton disabled={loadingScope || ("id" in scope && picked === null)}>{t("attendance.take.applyFilter")}</SubmitButton>
        </div>
      </ActionForm>
    </Dialog>
  );
}

/**
 * One student's sheet: large mark buttons, Clear mark, the note, who marked it and when. Its
 * title, the student's name, links to their Roll calls for staff (the row's name itself steps the mark).
 */
function NoteSheet({
  row,
  marks,
  historyLink,
  staff,
  onMark,
  onNote,
  onRemove,
  onClose,
}: {
  row: Row;
  marks: readonly Mark[];
  /** Whether the title links to the student's attendance history (staff only). */
  historyLink: boolean;
  /** Whether the viewer is staff, who learn that a Prefilled mark came from an Exception. */
  staff: boolean;
  onMark: (markId: number | null) => void;
  onNote: (note: string) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { t, f } = useI18n();
  const [note, setNoteText] = useState(row.note ?? "");
  return (
    <Dialog
      title={
        historyLink && row.studentPublicId ? (
          <Link
            href={`/attendance/students/${row.studentPublicId}`}
            title={t("attendance.student.open", { name: row.name })}
            className="inline-flex max-w-full items-center gap-1 underline decoration-line underline-offset-4 hover:text-pine hover:decoration-current"
          >
            <span className="truncate">{row.name}</span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-mute rtl:-scale-x-100" />
          </Link>
        ) : (
          row.name
        )
      }
      onClose={onClose}
      swipeToClose
    >
      {row.block && <BlockLine block={row.block} prefixed />}
      <div className="grid grid-cols-2 gap-2">
        {marks.map((m) => {
          const on = row.markId === m.id;
          return (
            <button
              key={m.id}
              type="button"
              aria-pressed={on}
              onClick={() => onMark(on ? null : m.id)}
              className={`inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl px-3 text-base font-bold transition-colors ${
                on ? "mark-tile-on" : "mark-tile"
              }`}
              style={{ "--c": m.color } as React.CSSProperties}
            >
              <span className={on ? "inline-flex" : "mark-tile-icon inline-flex"}>
                <MarkIcon mark={m} size="lg" />
              </span>
              {m.name}
            </button>
          );
        })}
        <button type="button" onClick={() => onMark(null)} disabled={row.markId === null} className={`${btn.secondary} min-h-14 rounded-2xl`}>
          {t("attendance.take.clearMark")}
        </button>
      </div>

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onNote(note);
        }}
      >
        <label className={label}>
          {t("attendance.take.noteLabel")}
          <textarea
            value={note}
            onChange={(e) => setNoteText(e.target.value)}
            maxLength={NOTE_MAX}
            rows={2}
            placeholder={t("attendance.take.notePlaceholder")}
            className={`${input} resize-none`}
          />
        </label>
        <div className="flex justify-end">
          <button type="submit" className={btn.secondary} disabled={note.trim() === (row.note ?? "")}>
            {t("attendance.take.saveNote")}
          </button>
        </div>
      </form>

      <p className="text-xs text-mute">
        {row.markedAt ? markedLine(t, row, staff, f.dateTime(row.markedAt)) : t("attendance.take.notMarked")}
      </p>

      <button
        type="button"
        className={`${btn.danger} self-start`}
        onClick={() => window.confirm(t("attendance.take.removeConfirm", { name: row.name })) && onRemove()}
      >
        <Trash2 aria-hidden />
        {t("attendance.take.remove")}
      </button>
    </Dialog>
  );
}

/**
 * Adding active students while the Roll call is open (or later). The page's refreshes keep what is
 * ticked (minus whoever is no longer addable); only the user's own add starts the list afresh.
 */
function AddStudents({
  rollCallId,
  addable,
  groups,
}: {
  rollCallId: number;
  addable: readonly ChecklistStudent[];
  groups: readonly ChecklistGroup[];
}) {
  const { t } = useI18n();
  const [added, setAdded] = useState(0);
  return (
    <details className="group rounded-[var(--radius-room)] bg-surface shadow-[var(--shadow-card)]">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-sm font-bold">
        <UserPlus aria-hidden className="size-4 text-mute" />
        {t("attendance.take.addStudents")}
        {/* `list-none` drops the native marker, so this shows open and closed instead. */}
        <ChevronDown
          aria-hidden
          className="ms-auto size-4 shrink-0 text-mute transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="px-4 pb-4">
        {addable.length === 0 ? (
          <Empty>{t("attendance.take.nobodyToAdd")}</Empty>
        ) : (
          <ActionForm action={addStudents.bind(null, rollCallId)} onSuccess={() => setAdded((n) => n + 1)} className="flex flex-col gap-3">
            <StudentChecklist key={added} students={addable} groups={groups} />
            <div className="flex justify-end">
              <SubmitButton variant="secondary">
                <Plus aria-hidden />
                {t("attendance.take.add")}
              </SubmitButton>
            </div>
          </ActionForm>
        )}
      </div>
    </details>
  );
}

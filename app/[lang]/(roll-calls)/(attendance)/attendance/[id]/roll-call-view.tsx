"use client";

import { useEffect, useEffectEvent, useId, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calendar, Check, ChevronDown, ChevronRight, Copy, Filter, MessageSquareText, Plus, Trash2, UserPlus } from "lucide-react";
import type { ActionState } from "@/lib/action";
import type { GroupKind } from "@/lib/group-kind";
import { groupSections } from "@/lib/group-sections";
import { useI18n } from "@/lib/i18n/client";
import { localDayKey } from "@/lib/time";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DateField } from "@/components/date-time-inputs";
import { Toast, type ToastState } from "@/components/toast";
import { Badge, Card, Dot, Empty } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { BlockLine } from "@/modules/attendance/components/block-line";
import { MarkIcon } from "@/modules/attendance/components/mark-icon";
import { StudentChecklist, type ChecklistGroup, type ChecklistStudent } from "@/modules/attendance/components/student-checklist";
import { guardUntitledLeave } from "@/modules/attendance/leave-guard";
import { NOTE_MAX, isPinnedMark, nextMark, nextOtherMark, otherMarksButton, progress } from "@/modules/attendance/marking";
import {
  ROLL_CALL_REFRESH_MS,
  needsFullRender,
  pollWhileVisible,
  readPollResponse,
  rollCallPollUrl,
  singleFlight,
  type PollOutcome,
} from "@/modules/attendance/poll";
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
import { Tip } from "@/components/ui/tooltip";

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
  "inline-flex min-h-10 items-center rounded-full bg-surface px-4 text-sm font-semibold text-ink shadow-[var(--shadow-card)] transition-[background-color,color,box-shadow] hover:shadow-[var(--shadow-lift)] data-pressed:bg-pine data-pressed:text-on-pine";

/**
 * Taking a Roll call on a phone: a sticky header with a title dropdown, a Filter button to limit
 * students, progress and Save, then one row per student under a heading per Group (Groups A–Z,
 * then "No group", each section's students A–Z). Leaving an open Roll call with no title warns
 * before navigating away. `readOnly` shows the same Roll call without any control: its title,
 * progress and each student's mark and note. A saved one can be copied into a new open one with
 * the same students and marks (no title), for Roll calls taken back to back.
 *
 * While shown it polls the Roll call alone (./poll.ts) and renders the latest answer in place of
 * `rollCall`, until the server renders the page again (after the viewer's own action), which wins.
 */
export function RollCallView({
  rollCall: served,
  titles,
  marks,
  groups,
  allGroups,
  locations,
  candidates,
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
  /** Every active Student, for the student filter dialog and adding students. */
  candidates: readonly ChecklistStudent[];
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
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const titleSelectRef = useRef<HTMLButtonElement>(null);
  const titleErrorId = useId();
  const router = useRouter();

  // No Realtime: fetch the Roll call again while the page is visible (never while hidden). A poll's
  // answer stands in for `served` until the server renders the page again: an answer to a request
  // sent before that is dropped (its `base` is no longer what is served), so it never undoes a newer
  // render. Optimistic changes still pending apply over either, so a poll never clobbers them.
  const [polled, setPolled] = useState<{ base: RollCall; rollCall: RollCall } | null>(null);
  const rollCall = polled !== null && polled.base === served ? polled.rollCall : served;
  const servedNow = useEffectEvent(() => served);
  const onPolled = useEffectEvent((base: RollCall, outcome: PollOutcome) => {
    if (base !== served || outcome.kind === "skip") return;
    if (outcome.kind === "gone") {
      router.refresh();
      return;
    }
    const known = { titleIds: new Set(titles.map((tt) => tt.id)), markIds: new Set(marks.map((m) => m.id)) };
    if (needsFullRender(rollCall, outcome.rollCall, known)) router.refresh();
    else if (JSON.stringify(outcome.rollCall) !== JSON.stringify(rollCall)) setPolled({ base, rollCall: outcome.rollCall });
  });
  const publicId = served.publicId;
  useEffect(() => {
    const flight = singleFlight(async (signal) => {
      const base = servedNow();
      const outcome = await readPollResponse(await fetch(rollCallPollUrl(publicId), { signal, cache: "no-store" }));
      if (!signal.aborted) onPolled(base, outcome);
    });
    const stop = pollWhileVisible(document, flight.run, ROLL_CALL_REFRESH_MS);
    return () => {
      stop();
      flight.stop();
    };
  }, [publicId]);
  const addable = useMemo(() => {
    const inIt = new Set(rollCall.students.map((s) => s.studentId));
    return candidates.filter((s) => !inIt.has(s.id));
  }, [candidates, rollCall.students]);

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
  const titleItems = selectableTitles.map((tt) => ({
    value: String(tt.id),
    label: tt.retiredAt === null ? tt.name : t("attendance.overview.retiredTitle", { name: tt.name }),
  }));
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

  const onTitleChange = (value: string | null) => {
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
            {readOnly ? (
              <h1 className={`truncate text-base font-bold ${currentTitle ? "" : "text-mute"}`}>
                {currentTitle?.name ?? t("attendance.untitled")}
              </h1>
            ) : selectableTitles.length === 0 ? (
              <p className="text-sm font-semibold text-warn">{t("attendance.start.noTitles")}</p>
            ) : (
              <Select
                items={titleItems}
                value={optimisticTitleId === null ? null : String(optimisticTitleId)}
                onValueChange={onTitleChange}
                placeholder={t("attendance.take.chooseTitle")}
              >
                <SelectTrigger
                  ref={titleSelectRef}
                  aria-label={t("attendance.start.titleStep")}
                  aria-invalid={titleError || undefined}
                  aria-describedby={titleError ? titleErrorId : undefined}
                  className="w-full max-w-sm text-base font-bold"
                />
                <SelectContent>
                  {titleItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {titleError && (
              <p id={titleErrorId} role="alert" className="mt-1 text-xs font-semibold text-danger">
                {t("attendance.errors.pickTitle")}
              </p>
            )}
            <p className="mt-1 flex flex-wrap items-center gap-x-1 text-xs text-mute">
              {!readOnly && staff ? (
                <Tip label={t("attendance.take.changeDate")} describe>
                  <Button
                    onClick={() => setEditingDate(true)}
                    aria-haspopup="dialog"
                    className="-ms-1 inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 underline decoration-line underline-offset-4 hover:bg-surface-hover hover:text-pine hover:decoration-current"
                  >
                    <Calendar aria-hidden className="size-3.5 shrink-0" />
                    <span>{f.dateTime(optimisticStartedAt)}</span>
                  </Button>
                </Tip>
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
              <Tip label={t("attendance.take.filterStudents")}>
                <Button
                  variant="secondary"
                  onClick={() => setFiltering(true)}
                  aria-label={t("attendance.take.filterStudents")}
                  aria-haspopup="dialog"
                  className={`!px-2.5 ${isFiltered ? "!text-pine ring-1 ring-pine/30" : ""}`}
                >
                  <Filter aria-hidden />
                </Button>
              </Tip>
            )}
            {rollCall.status !== "open" ? (
              <>
                <Badge>{t("attendance.take.savedAt", { time: f.dateTime(rollCall.savedAt!) })}</Badge>
                <Tip label={t("attendance.take.copyHint")} describe>
                  <Button
                    variant="secondary"
                    disabled={copying}
                    onClick={() => startCopy(async () => failed(await copyRollCall(rollCall.id)))}
                  >
                    <Copy aria-hidden />
                    {t("attendance.take.copy")}
                  </Button>
                </Tip>
              </>
            ) : readOnly ? (
              <Badge tone="amber">{t("attendance.status.open")}</Badge>
            ) : (
              <Button variant="primary" onClick={onSave}>
                <Check aria-hidden />
                {t("attendance.take.save")}
              </Button>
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
                          <Button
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
                          </Button>
                          <div className="flex items-center gap-1">
                            {pinnedMarks.map((m) => {
                              const on = r.markId === m.id;
                              return (
                                <Tip key={m.id} label={m.name}>
                                  <Toggle
                                    pressed={on}
                                    onPressedChange={(pressed) => mark(r.studentId, pressed ? m.id : null)}
                                    aria-label={m.name}
                                    className={`inline-flex size-10 items-center justify-center rounded-full transition-colors ${
                                      on ? "mark-pill-on" : "mark-pill"
                                    }`}
                                    style={{ "--c": m.color } as React.CSSProperties}
                                  >
                                    <MarkIcon mark={m} />
                                  </Toggle>
                                </Tip>
                              );
                            })}
                            {other.mark && (
                              <Tip label={other.mark.name} describe>
                                <Toggle
                                  pressed={other.on}
                                  onPressedChange={() => mark(r.studentId, nextOtherMark(r.markId, marks))}
                                  aria-label={t(other.on ? "attendance.take.otherHeld" : "attendance.take.otherGives", {
                                    mark: other.mark.name,
                                  })}
                                  className={`inline-flex size-10 items-center justify-center rounded-full transition-colors ${
                                    other.on ? "mark-pill-on" : "mark-pill-off"
                                  }`}
                                  style={other.on ? ({ "--c": other.mark.color } as React.CSSProperties) : undefined}
                                >
                                  <MarkIcon mark={other.mark} />
                                </Toggle>
                              </Tip>
                            )}
                            <Tip label={t("attendance.take.note")} describe>
                              <Button
                                variant="ghostIcon"
                                onClick={() => setSheet(r.studentId)}
                                aria-label={`${t("attendance.take.note")}: ${r.name}`}
                                className={`min-h-10 ${r.note ? "!text-pine" : ""}`}
                              >
                                <MessageSquareText aria-hidden />
                              </Button>
                            </Tip>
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
        <Button variant="danger" className="self-start" onClick={() => setConfirmingDelete(true)}>
          <Trash2 aria-hidden />
          {t("attendance.take.delete")}
        </Button>
      )}
      {confirmingDelete && (
        <ConfirmDialog
          title={t("attendance.take.deleteConfirm")}
          confirmLabel={t("attendance.take.delete")}
          variant="danger"
          onConfirm={() => {
            setBypassGuard(true);
            startTransition(async () => {
              const res = await deleteRollCall(rollCall.id);
              if (res?.error) {
                setBypassGuard(false);
                failed(res);
              }
            });
          }}
          onClose={() => setConfirmingDelete(false)}
        />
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
              <Button variant="danger" disabled={discarding} onClick={onDiscardAndLeave}>
                <Trash2 aria-hidden />
                {t("attendance.take.discardRollCall")}
              </Button>
            )}
            <Button variant="secondary" disabled={discarding} onClick={onLeaveAnyway}>
              {t("attendance.take.leaveAnyway")}
            </Button>
            <Button variant="primary" data-autofocus disabled={discarding} onClick={onStayFromLeaveDialog}>
              {t("attendance.take.stay")}
            </Button>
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
        <Field>
          <FieldLabel>{t("attendance.take.dateLabel")}</FieldLabel>
          <DateField value={draftDay} onValueChange={(v) => setDraftDay(v ?? "")} max={today} required autoFocus />
        </Field>
        <p className="text-xs text-mute">{t("attendance.take.dateHint", { time: f.time(startedAt) })}</p>
        {isFutureError && (
          <p role="alert" className="text-xs font-semibold text-danger">
            {t("attendance.errors.futureDate")}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={saving || !preview.ok}>
            {t("common.save")}
          </Button>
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

  const pickItems = [{ value: "", label: t("attendance.start.choose") }, ...options.map((o) => ({ value: String(o.id), label: o.name }))];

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
            // Pressing the chosen one again applies it again: its students replace what was ticked since.
            <Toggle
              key={kind}
              pressed={scope.kind === kind}
              onPressedChange={() => applyScopeChoice(kind === "everyone" || kind === "selection" ? { kind } : { kind, id: null })}
              className={chip}
            >
              {t(`attendance.start.scope.${kind}`)}
            </Toggle>
          ))}
        </div>

        {"id" in scope && (
          <Field className="max-w-xs">
            <FieldLabel>{t(PICK_LABEL[scope.kind])}</FieldLabel>
            <Select
              items={pickItems}
              value={picked === null ? "" : String(picked)}
              onValueChange={(next) => applyScopeChoice({ kind: scope.kind, id: next ? Number(next) : null })}
            >
              <SelectTrigger />
              <SelectContent>
                {pickItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {scope.kind === "location" && <FieldDescription>{t("attendance.start.locationHint")}</FieldDescription>}
          </Field>
        )}

        <div className={loadingScope ? "opacity-60" : undefined} aria-busy={loadingScope}>
          <StudentChecklist key={checklistKey} students={candidates} groups={ofKind("group")} defaultChecked={chosen} />
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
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
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  return (
    <Dialog
      title={
        historyLink && row.studentPublicId ? (
          <Tip label={t("attendance.student.open", { name: row.name })} describe>
            <Link
              href={`/attendance/students/${row.studentPublicId}`}
              className="inline-flex max-w-full items-center gap-1 underline decoration-line underline-offset-4 hover:text-pine hover:decoration-current"
            >
              <span className="truncate">{row.name}</span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-mute rtl:-scale-x-100" />
            </Link>
          </Tip>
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
            <Toggle
              key={m.id}
              pressed={on}
              onPressedChange={(pressed) => onMark(pressed ? m.id : null)}
              className={`inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl px-3 text-base font-bold transition-colors ${
                on ? "mark-tile-on" : "mark-tile"
              }`}
              style={{ "--c": m.color } as React.CSSProperties}
            >
              <span className={on ? "inline-flex" : "mark-tile-icon inline-flex"}>
                <MarkIcon mark={m} size="lg" />
              </span>
              {m.name}
            </Toggle>
          );
        })}
        <Button variant="secondary" onClick={() => onMark(null)} disabled={row.markId === null} className="min-h-14 rounded-2xl">
          {t("attendance.take.clearMark")}
        </Button>
      </div>

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onNote(note);
        }}
      >
        <Field>
          <FieldLabel>{t("attendance.take.noteLabel")}</FieldLabel>
          <Textarea
            value={note}
            onValueChange={setNoteText}
            maxLength={NOTE_MAX}
            rows={2}
            placeholder={t("attendance.take.notePlaceholder")}
            className="resize-none"
          />
        </Field>
        <div className="flex justify-end">
          <Button type="submit" variant="secondary" disabled={note.trim() === (row.note ?? "")}>
            {t("attendance.take.saveNote")}
          </Button>
        </div>
      </form>

      <p className="text-xs text-mute">
        {row.markedAt ? markedLine(t, row, staff, f.dateTime(row.markedAt)) : t("attendance.take.notMarked")}
      </p>

      <Button variant="danger" className="self-start" onClick={() => setConfirmingRemove(true)}>
        <Trash2 aria-hidden />
        {t("attendance.take.remove")}
      </Button>
      {confirmingRemove && (
        <ConfirmDialog
          title={t("attendance.take.removeConfirm", { name: row.name })}
          confirmLabel={t("attendance.take.remove")}
          variant="danger"
          onConfirm={onRemove}
          onClose={() => setConfirmingRemove(false)}
        />
      )}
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
    <Collapsible className="group rounded-[var(--radius-room)] bg-surface shadow-[var(--shadow-card)]">
      <CollapsibleTrigger className="flex min-h-12 w-full items-center gap-2 rounded-[var(--radius-room)] px-4 text-start text-sm font-bold">
        <UserPlus aria-hidden className="size-4 text-mute" />
        {t("attendance.take.addStudents")}
        <ChevronDown
          aria-hidden
          className="ms-auto size-4 shrink-0 text-mute transition-transform group-data-open:rotate-180 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      {/* Stays mounted while closed, so what is ticked is still ticked on opening it again. */}
      <CollapsiblePanel keepMounted className="px-4 pb-4">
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
      </CollapsiblePanel>
    </Collapsible>
  );
}

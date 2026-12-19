"use client";

import { useEffect, useEffectEvent, useId, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, Calendar, Check, CircleCheck, Copy, Ellipsis, Filter, LoaderCircle, MessageSquareText, Pencil, Trash2 } from "lucide-react";
import type { ActionState } from "@/lib/action";
import { callAction } from "@/lib/call-action";
import { groupSections } from "@/lib/group-sections";
import { useI18n } from "@/lib/i18n/client";
import { Toast, type ToastState } from "@/components/toast";
import { Badge, Card, Dot, Empty, Notice } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { BlockLine } from "@/modules/attendance/components/block-line";
import { MarkIcon } from "@/modules/attendance/components/mark-icon";
import type { ChecklistGroup, ChecklistStudent } from "@/modules/attendance/components/student-checklist";
import { guardUntitledLeave } from "@/modules/attendance/leave-guard";
import { heldOtherMark, isPinnedMark, nameTapMark, nextUnmarked, progress } from "@/modules/attendance/marking";
import {
  ROLL_CALL_REFRESH_MS,
  needsFullRender,
  pollWhileVisible,
  readPollResponse,
  rollCallPollUrl,
  singleFlight,
  type PollOutcome,
} from "@/modules/attendance/poll";
import { batchEdits, changes, drop, edit, NO_EDITS, type PendingEdits, type RowEdit } from "@/modules/attendance/roll-call-edit";
import type { RollCall } from "@/modules/attendance/roll-calls";
import {
  copyRollCall,
  deleteRollCall,
  removeStudent,
  restoreStudent,
  saveRollCall,
  saveRollCallEdits,
  setMark,
  setNote,
  setRollCallTitle,
} from "../actions";
import { Tip } from "@/components/ui/tooltip";
import { AddStudents } from "./add-students";
import { ChangeDateDialog } from "./change-date-dialog";
import { EditReviewDialog } from "./edit-review-dialog";
import { OtherMarksPicker } from "./mark-tiles";
import { NoteSheet } from "./note-sheet";
import { ReadOnlyRow, type Mark, type Row } from "./roll-call-row";
import { StudentFilterDialog, type GroupOption, type LocationOption } from "./student-filter-dialog";

type TitleOption = { id: number; name: string; retiredAt: string | null };
type Patch = { markId?: number | null; note?: string | null; removed?: true };

/**
 * Taking a Roll call on a phone: a sticky header with a title dropdown, a Filter button to limit
 * students, progress and Save, then one row per student under a heading per Group (Groups A–Z,
 * then "No group", each section's students A–Z). Leaving an open Roll call with no title warns
 * before navigating away, and saving with unmarked students asks first; once saved, a message links
 * back to the list. `readOnly` shows the same Roll call without any control: its title, progress and
 * each student's mark and note. A saved one opens that way for staff too, until they turn on Edit to
 * correct it: there marks and notes stay on the page until staff review and confirm them, saved in
 * one step as on the Report matrix (the title, date and students still change at once). A saved one can be copied into a new open one with the same students and marks (no
 * title), for Roll calls taken back to back.
 *
 * While shown it polls the Roll call alone (./poll.ts) and renders the latest answer in place of
 * `rollCall`, until the server renders the page again (after the viewer's own action), which wins.
 */
export function RollCallView({
  rollCall: served,
  titles,
  titlesUsedToday = [],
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
  /** The titles other Roll calls started today are under: marked in the dropdown, still selectable. */
  titlesUsedToday?: readonly number[];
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
  const [picking, setPicking] = useState<number | null>(null);
  const [filtering, setFiltering] = useState(false);
  const [editingDate, setEditingDate] = useState(false);
  const [titleError, setTitleError] = useState(false);
  const [pendingLeaveHref, setPendingLeaveHref] = useState<string | null>(null);
  const [bypassGuard, setBypassGuard] = useState(false);
  const [discarding, startDiscard] = useTransition();
  const [copying, startCopy] = useTransition();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmingSave, setConfirmingSave] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  // A saved Roll call shows read-only until staff turn on Edit (a Roll call taker never may). Its
  // mark and note changes are pending against the rows as they were when Edit was turned on.
  const [correcting, setCorrecting] = useState<{ base: readonly Row[]; pending: PendingEdits } | null>(null);
  const editing = correcting !== null;
  const [review, setReview] = useState<{ saving: boolean; error: string | null; conflicts: ReadonlySet<number> | null } | null>(null);
  const [discardingEdits, setDiscardingEdits] = useState(false);
  const titleSelectRef = useRef<HTMLButtonElement>(null);
  // Each student's changes still on the way to the server (a count: taps can overlap), for the
  // row's saving indicator; and the student whose row last had focus, where Next unmarked goes on from.
  const [saving, setSaving] = useState<ReadonlyMap<number, number>>(new Map());
  const lastFocused = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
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
  // While correcting a saved one, each row shows its pending mark and note.
  const corrected = correcting
    ? rows.map((r) => {
        const p = correcting.pending[r.studentId];
        if (!p) return r;
        return {
          ...r,
          ...(p.markId !== undefined && { markId: p.markId, prefilled: false }),
          ...(p.note !== undefined && { note: p.note }),
        };
      })
    : rows;
  const shown = corrected.filter((r) => !r.removed);
  const sections = groupSections(shown, groups, f.compare);
  const headed = sections.some((s) => s.group);
  const activeTitles = titles.filter((tt) => tt.retiredAt === null);
  const currentTitle = titles.find((tt) => tt.id === optimisticTitleId) ?? null;
  const selectableTitles =
    currentTitle && currentTitle.retiredAt !== null ? [...activeTitles, currentTitle] : activeTitles;
  const titleItems = selectableTitles.map((tt) => ({
    value: String(tt.id),
    label: tt.retiredAt === null ? tt.name : t("attendance.overview.retiredTitle", { name: tt.name }),
    usedToday: titlesUsedToday.includes(tt.id),
  }));
  const activeMarks = marks.filter((m) => m.retiredAt === null);
  const markOf = (id: number | null) => marks.find((m) => m.id === id) ?? null;
  const pinnedMarks = activeMarks.filter(isPinnedMark);
  const otherMarks = activeMarks.filter((m) => !isPinnedMark(m));
  const stats = progress(shown, marks);
  const done = stats.total > 0 && stats.unmarked === 0;
  const listed = sections.flatMap((s) => s.students);
  const editable = !readOnly && (rollCall.status === "open" || editing);

  // Next unmarked: scroll to the next unmarked student after the row last in focus and focus their name.
  const toNextUnmarked = () => {
    const id = nextUnmarked(listed, lastFocused.current);
    const target = id === null ? null : listRef.current?.querySelector<HTMLElement>(`[data-student="${id}"] [data-name]`);
    if (!target) return;
    lastFocused.current = id;
    const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: "center", behavior: smooth ? "smooth" : "auto" });
  };

  // Warn before leaving when an open Roll call still has no title selected.
  const shouldGuardLeave = !readOnly && rollCall.status === "open" && optimisticTitleId === null && !bypassGuard;
  useEffect(() => {
    if (!shouldGuardLeave) return;
    return guardUntitledLeave(window, document, (href) => setPendingLeaveHref(href));
  }, [shouldGuardLeave]);

  const say = (tone: ToastState["tone"], text: string, onUndo?: () => void) =>
    setToast((prev) => ({ id: (prev?.id ?? 0) + 1, tone, text, onUndo }));
  const failed = (res: ActionState) => {
    if (res?.error) say("error", t.message(res.error));
  };
  const count = (studentId: number, by: 1 | -1) =>
    setSaving((prev) => {
      const next = new Map(prev);
      const n = (next.get(studentId) ?? 0) + by;
      if (n > 0) next.set(studentId, n);
      else next.delete(studentId);
      return next;
    });
  const change = (studentId: number, patch: Patch, call: () => Promise<ActionState>, onSaved?: () => void) => {
    count(studentId, 1);
    startTransition(async () => {
      apply({ studentId, patch });
      try {
        const res = await callAction(call);
        failed(res);
        if (!res?.error) onSaved?.();
      } finally {
        count(studentId, -1);
      }
    });
  };
  const correct = (studentId: number, patch: RowEdit) =>
    setCorrecting((c) => {
      const base = c?.base.find((r) => r.studentId === studentId);
      return c && base ? { ...c, pending: edit(c.pending, base, patch) } : c;
    });
  const mark = (studentId: number, markId: number | null) =>
    editing ? correct(studentId, { markId }) : change(studentId, { markId }, () => setMark(rollCall.id, studentId, markId));
  const note = (studentId: number, text: string) =>
    editing
      ? correct(studentId, { note: text })
      : change(studentId, { note: text.trim() || null }, () => setNote(rollCall.id, studentId, text));

  const pendingChanges = correcting ? changes(correcting.base, correcting.pending) : [];
  const startCorrecting = () => setCorrecting({ base: rows, pending: NO_EDITS });
  const stopCorrecting = () => {
    setCorrecting(null);
    setReview(null);
    setDiscardingEdits(false);
  };
  const confirmEdits = () => {
    if (!correcting) return;
    const edits = batchEdits(rollCall.id, correcting.base, correcting.pending);
    setReview({ saving: true, error: null, conflicts: null });
    startTransition(async () => {
      const res = await callAction(() => saveRollCallEdits(edits));
      if (res.ok) {
        stopCorrecting();
        say("ok", t("attendance.report.savedToast", { count: edits.length }));
      } else if ("conflicts" in res) {
        setReview({ saving: false, error: null, conflicts: new Set(res.conflicts.map((c) => c.studentId)) });
      } else {
        setReview({ saving: false, error: t.message(res.error), conflicts: null });
      }
    });
  };

  // Removing acts at once; Undo in the toast puts the student back with the mark and note they had.
  const remove = (r: Row) => {
    // What they had as saved, not a pending correction; a pending one goes with them.
    const saved = rows.find((x) => x.studentId === r.studentId) ?? r;
    const removed = { studentId: r.studentId, markId: saved.markId, note: saved.note, prefilled: saved.prefilled };
    setSheet(null);
    setCorrecting((c) => c && { ...c, pending: drop(c.pending, r.studentId) });
    change(r.studentId, { removed: true }, () => removeStudent(rollCall.id, r.studentId), () =>
      say("ok", t("attendance.take.removed", { name: r.name }), () =>
        startTransition(async () => {
          const res = await callAction(() => restoreStudent(rollCall.id, removed));
          if (res?.error) failed(res);
          else say("ok", t("admin.toast.undone"));
        }),
      ),
    );
  };

  const onTitleChange = (value: string | null) => {
    const nextId = value ? Number(value) : null;
    if (nextId !== null) setTitleError(false);
    startTransition(async () => {
      setOptimisticTitleId(nextId);
      failed(await callAction(() => setRollCallTitle(rollCall.id, nextId)));
    });
  };

  const onSave = () => {
    if (optimisticTitleId === null) {
      setTitleError(true);
      titleSelectRef.current?.focus();
      return;
    }
    if (stats.unmarked > 0) setConfirmingSave(true);
    else save();
  };

  const save = () =>
    startTransition(async () => {
      const res = await callAction(() => saveRollCall(rollCall.id));
      failed(res);
      if (!res?.error) setJustSaved(true);
    });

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
      const res = await callAction(() => deleteRollCall(rollCall.id, href));
      if (res?.error) {
        setBypassGuard(false);
        setPendingLeaveHref(null);
        failed(res);
      }
    });
  };

  const sheetRow = shown.find((r) => r.studentId === sheet) ?? null;
  const pickingRow = shown.find((r) => r.studentId === picking) ?? null;
  const scopeLine = t(`attendance.take.scope.${rollCall.scope.kind}`, { name: rollCall.scope.label ?? "" });
  const isFiltered = rollCall.scope.kind !== "everyone";

  return (
    <div className="flex flex-col gap-4">
      <header className="sticky top-14 z-20 -mx-4 flex flex-col gap-2 bg-ground/95 px-4 py-3 backdrop-blur-md sm:mx-0 sm:rounded-[var(--radius-room)] sm:bg-surface sm:shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-start gap-2 sm:flex-nowrap sm:gap-3">
          <div className="min-w-0 flex-1 basis-48">
            {!editable ? (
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
                      {item.usedToday && (
                        <span className="ms-2">
                          <Badge>{t("attendance.take.usedToday")}</Badge>
                        </span>
                      )}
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
            <div className="mt-1 flex flex-wrap items-center gap-x-1 text-xs text-mute">
              {editable && staff ? (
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
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {editable && (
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
                {!readOnly && !editing && (
                  <Tip label={t("attendance.take.editHint")} describe>
                    <Button variant="secondary" onClick={startCorrecting}>
                      <Pencil aria-hidden />
                      {t("attendance.take.edit")}
                    </Button>
                  </Tip>
                )}
                {editing && (
                  <>
                    <Button variant="ghost" onClick={() => (pendingChanges.length > 0 ? setDiscardingEdits(true) : stopCorrecting())}>
                      {t("common.cancel")}
                    </Button>
                    <Button
                      variant="primary"
                      disabled={pendingChanges.length === 0}
                      onClick={() => setReview({ saving: false, error: null, conflicts: null })}
                    >
                      <Check aria-hidden />
                      {t("attendance.report.saveChanges", { count: pendingChanges.length })}
                    </Button>
                  </>
                )}
                <Tip label={t("attendance.take.copyHint")} describe>
                  <Button
                    variant="secondary"
                    disabled={copying}
                    onClick={() => startCopy(async () => failed(await callAction(() => copyRollCall(rollCall.id))))}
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
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-2">
          <p
            className={`flex items-center gap-1.5 text-sm font-semibold ${done ? "text-ok" : ""}`}
            data-done={done ? "" : undefined}
            aria-live="polite"
          >
            {done && <CircleCheck aria-hidden className="size-4 shrink-0" />}
            {done
              ? t("attendance.take.allMarked", { total: stats.total })
              : t("attendance.take.markedOf", { marked: stats.marked, total: stats.total })}
          </p>
          {editable && stats.unmarked > 0 && (
            <Button variant="ghost" onClick={toNextUnmarked} className="-me-2 !py-1 text-sm">
              <ArrowDown aria-hidden />
              {t("attendance.take.nextUnmarked")}
            </Button>
          )}
        </div>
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

      {justSaved && (
        <Notice tone="ok">
          <span>{t("attendance.take.savedNotice")}</span>{" "}
          <Link href="/attendance" className="underline underline-offset-4">
            {t("attendance.take.backToList")}
          </Link>
        </Notice>
      )}

      <Card>
        {shown.length === 0 ? (
          <Empty>{t("attendance.take.empty")}</Empty>
        ) : (
          <div ref={listRef} className="flex flex-col gap-4">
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
                      if (!editable) return <ReadOnlyRow key={r.studentId} row={r} mark={current} staff={staff} />;
                      // One line per row: the name cycles present, absent and unmarked; ✓ and ✗
                      // toggle; the other-marks button opens the picker of every other mark (a
                      // retired one still on the row shows on it).
                      const held = heldOtherMark(r.markId, marks);
                      const busy = saving.has(r.studentId);
                      return (
                        <li
                          key={r.studentId}
                          data-student={r.studentId}
                          aria-busy={busy || undefined}
                          onFocus={() => (lastFocused.current = r.studentId)}
                          className="flex items-center gap-2 py-1"
                        >
                          <Button
                            data-name
                            onClick={() => mark(r.studentId, nameTapMark(r.markId, marks))}
                            aria-label={t("attendance.take.cycle", { name: r.name, mark: current?.name ?? t("attendance.take.unmarked") })}
                            className="flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-[0.5rem] px-1 text-start hover:bg-surface-hover"
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-sm font-semibold">{r.name}</span>
                              {busy && (
                                <LoaderCircle
                                  data-testid="saving"
                                  aria-hidden
                                  className="size-3.5 shrink-0 text-mute motion-safe:animate-spin"
                                />
                              )}
                            </span>
                            {/* At most one line under the name, the note else the Block; the sheet shows both and who marked. */}
                            {r.note ? (
                              <span data-meta className="truncate text-xs text-mute">
                                {r.note}
                              </span>
                            ) : (
                              r.block && (
                                <span data-meta className="flex min-w-0">
                                  <BlockLine block={r.block} />
                                </span>
                              )
                            )}
                          </Button>
                          <div className="flex shrink-0 items-center gap-2">
                            {pinnedMarks.map((m) => {
                              const on = r.markId === m.id;
                              return (
                                <Tip key={m.id} label={m.name}>
                                  <Toggle
                                    pressed={on}
                                    onPressedChange={(pressed) => mark(r.studentId, pressed ? m.id : null)}
                                    aria-label={m.name}
                                    className={`inline-flex size-11 items-center justify-center rounded-full transition-colors ${
                                      on ? "mark-pill-on" : "mark-pill"
                                    }`}
                                    style={{ "--c": m.color } as React.CSSProperties}
                                  >
                                    <MarkIcon mark={m} />
                                  </Toggle>
                                </Tip>
                              );
                            })}
                            <Tip label={held?.name ?? t("attendance.take.otherMarks")} describe>
                              <Button
                                onClick={() => setPicking(r.studentId)}
                                aria-haspopup="dialog"
                                aria-label={
                                  held ? t("attendance.take.otherHeld", { mark: held.name }) : t("attendance.take.otherPick")
                                }
                                className={`inline-flex size-11 items-center justify-center rounded-full transition-colors ${
                                  held ? "mark-pill-on" : "mark-pill-off"
                                }`}
                                style={held ? ({ "--c": held.color } as React.CSSProperties) : undefined}
                              >
                                {held ? <MarkIcon mark={held} /> : <Ellipsis aria-hidden className="size-5" />}
                              </Button>
                            </Tip>
                            <Tip label={t("attendance.take.note")} describe>
                              <Button
                                variant="ghostIcon"
                                onClick={() => setSheet(r.studentId)}
                                aria-label={`${t("attendance.take.note")}: ${r.name}`}
                                className={`size-11 ${r.note ? "!text-pine" : ""}`}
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

      {editable && <AddStudents rollCallId={rollCall.id} addable={addable} groups={groups} />}

      {editable && staff && (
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
              const res = await callAction(() => deleteRollCall(rollCall.id));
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

      {editingDate && editable && staff && (
        <ChangeDateDialog
          rollCallId={rollCall.id}
          startedAt={optimisticStartedAt}
          onOptimisticChange={setOptimisticStartedAt}
          onClose={() => setEditingDate(false)}
          onError={failed}
        />
      )}

      {confirmingSave && (
        <ConfirmDialog
          title={t("attendance.take.unmarkedConfirm", { count: stats.unmarked })}
          confirmLabel={t("attendance.take.saveAnyway")}
          onConfirm={save}
          onClose={() => setConfirmingSave(false)}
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

      {pickingRow && (
        <OtherMarksPicker
          name={pickingRow.name}
          marks={otherMarks}
          markId={pickingRow.markId}
          onMark={(markId) => mark(pickingRow.studentId, markId)}
          onClose={() => setPicking(null)}
        />
      )}

      {sheetRow && (
        <NoteSheet
          row={sheetRow}
          marks={activeMarks}
          historyLink={staff}
          staff={staff}
          onMark={(markId) => mark(sheetRow.studentId, markId)}
          onNote={(text) => note(sheetRow.studentId, text)}
          onRemove={() => remove(sheetRow)}
          onClose={() => setSheet(null)}
        />
      )}
      {review && correcting && (
        <EditReviewDialog
          changes={pendingChanges}
          conflicts={review.conflicts}
          markOf={markOf}
          saving={review.saving}
          error={review.error}
          onClose={() => setReview(null)}
          onConfirm={confirmEdits}
          onReload={() => {
            stopCorrecting();
            router.refresh();
          }}
        />
      )}

      {discardingEdits && (
        <Dialog title={t("attendance.report.discardTitle")} onClose={() => setDiscardingEdits(false)}>
          <p className="text-sm text-mute">{t("attendance.take.discardBody", { count: pendingChanges.length })}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="danger" onClick={stopCorrecting}>
              {t("attendance.report.discardChanges")}
            </Button>
            <Button variant="primary" data-autofocus onClick={() => setDiscardingEdits(false)}>
              {t("attendance.report.keepEditing")}
            </Button>
          </div>
        </Dialog>
      )}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

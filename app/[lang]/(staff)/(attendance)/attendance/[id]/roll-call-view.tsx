"use client";

import { useEffect, useMemo, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, ChevronRight, MessageSquareText, Plus, Trash2, UserPlus } from "lucide-react";
import type { ActionState } from "@/lib/action";
import { groupSections } from "@/lib/group-sections";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { Toast, type ToastState } from "@/components/toast";
import { Badge, Card, Dot, Empty, btn, input, label } from "@/components/ui";
import { BlockLine } from "@/modules/attendance/components/block-line";
import { MarkIcon } from "@/modules/attendance/components/mark-icon";
import { StudentChecklist, type ChecklistGroup, type ChecklistStudent } from "@/modules/attendance/components/student-checklist";
import { NOTE_MAX, nextMark, progress } from "@/modules/attendance/marking";
import { ROLL_CALL_REFRESH_MS, pollWhileVisible } from "@/modules/attendance/poll";
import type { MarkKey } from "@/modules/attendance/lists";
import type { RollCall, RollCallStudent } from "@/modules/attendance/roll-calls";
import { addStudents, deleteRollCall, removeStudent, saveRollCall, setMark, setNote } from "../actions";

type Mark = { id: number; key: MarkKey | null; name: string; color: string; retiredAt: string | null };
type Patch = { markId?: number | null; note?: string | null; removed?: true };
type Row = RollCallStudent & { name: string; removed?: true };

/**
 * Taking a Roll call on a phone (variant A of #83): a sticky header with the progress and Save,
 * then one row per student, under a heading per Group (Groups A–Z, then "No group", each section's
 * students A–Z). An icon button per active mark sets it, the active one clears
 * it, and tapping the name steps to the next mark. Each tap is its own Server Action, shown at once and
 * corrected by the page's next render; nothing is kept as a draft. Colleagues may mark the same
 * Roll call: the page refreshes while it is in view, the last write wins per student, and a row
 * someone else marked says who and when. A saved Roll call opens the same way, for corrections,
 * and any Roll call can be deleted from the foot of the page.
 */
export function RollCallView({
  rollCall,
  marks,
  groups,
  addable,
  viewerId,
}: {
  rollCall: RollCall;
  /** Every mark in list order, retired ones included (old rows may have one). */
  marks: readonly Mark[];
  /** Every Group (Clubs excluded), for subdividing the student list and checklist. */
  groups: readonly ChecklistGroup[];
  /** Active students not in the Roll call. */
  addable: readonly ChecklistStudent[];
  viewerId: string;
}) {
  const { t, f } = useI18n();
  const [, startTransition] = useTransition();
  const [toast, setToast] = useState<ToastState | null>(null);
  const [sheet, setSheet] = useState<number | null>(null);
  const router = useRouter();
  // No Realtime: fetch the rows again while the page is visible (never while hidden).
  useEffect(() => pollWhileVisible(document, () => router.refresh(), ROLL_CALL_REFRESH_MS), [router]);

  const named = useMemo<Row[]>(
    () => rollCall.students.map((s) => ({ ...s, name: t("common.sortName", { first: s.firstName, last: s.lastName }) })),
    [rollCall.students, t],
  );
  const [rows, apply] = useOptimistic(named, (state: Row[], { studentId, patch }: { studentId: number; patch: Patch }) =>
    state.map((r) => (r.studentId === studentId ? { ...r, ...patch, markedById: viewerId, markedAt: new Date().toISOString() } : r)),
  );
  const shown = rows.filter((r) => !r.removed);
  const sections = groupSections(shown, groups, f.compare);
  const headed = sections.some((s) => s.group);
  const activeMarks = marks.filter((m) => m.retiredAt === null);
  const markOf = (id: number | null) => marks.find((m) => m.id === id) ?? null;
  const stats = progress(shown, marks);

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

  const sheetRow = shown.find((r) => r.studentId === sheet) ?? null;
  const scopeLine = t(`attendance.take.scope.${rollCall.scope.kind}`, { name: rollCall.scope.label ?? "" });

  return (
    <div className="flex flex-col gap-4">
      <header className="sticky top-14 z-20 -mx-4 flex flex-col gap-2 bg-ground/95 px-4 py-3 backdrop-blur-md sm:mx-0 sm:rounded-[var(--radius-room)] sm:bg-surface sm:shadow-[var(--shadow-card)]">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-bold tracking-[-0.01em]">{rollCall.title}</h1>
            <p className="text-xs text-mute">
              {f.dateTime(rollCall.startedAt)} · {scopeLine}
            </p>
          </div>
          {rollCall.status === "open" ? (
            <button
              type="button"
              className={btn.primary}
              onClick={() => startTransition(async () => failed(await saveRollCall(rollCall.id)))}
            >
              <Check aria-hidden />
              {t("attendance.take.save")}
            </button>
          ) : (
            <Badge>{t("attendance.take.savedAt", { time: f.dateTime(rollCall.savedAt!) })}</Badge>
          )}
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
                      // A retired mark still on the row gets a pill too, so it can be cleared.
                      const pills = current && current.retiredAt !== null ? [...activeMarks, current] : activeMarks;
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
                              <span className="truncate text-xs text-mute">
                                {t("attendance.take.markedBy", { name: r.markedBy ?? "—", time: f.time(r.markedAt) })}
                              </span>
                            )}
                          </button>
                          <div className="flex items-center gap-1">
                            {pills.map((m) => {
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

      <AddStudents rollCallId={rollCall.id} addable={addable} groups={groups} />

      <button
        type="button"
        className={`${btn.danger} self-start`}
        onClick={() =>
          window.confirm(t("attendance.take.deleteConfirm")) && startTransition(async () => failed(await deleteRollCall(rollCall.id)))
        }
      >
        <Trash2 aria-hidden />
        {t("attendance.take.delete")}
      </button>

      {sheetRow && (
        <NoteSheet
          row={sheetRow}
          marks={activeMarks}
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

/**
 * One student's sheet: large mark buttons, Clear mark, the note, who marked it and when. Its
 * title, the student's name, links to their Roll calls (the row's name itself steps the mark).
 */
function NoteSheet({
  row,
  marks,
  onMark,
  onNote,
  onRemove,
  onClose,
}: {
  row: Row;
  marks: readonly Mark[];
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
        <Link
          href={`/attendance/students/${row.studentId}`}
          title={t("attendance.student.open", { name: row.name })}
          className="inline-flex max-w-full items-center gap-1 underline decoration-line underline-offset-4 hover:text-pine hover:decoration-current"
        >
          <span className="truncate">{row.name}</span>
          <ChevronRight aria-hidden className="size-4 shrink-0 text-mute rtl:-scale-x-100" />
        </Link>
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
                <MarkIcon mark={m} className="size-6" />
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
        {row.markedAt
          ? t("attendance.take.markedBy", { name: row.markedBy ?? "—", time: f.dateTime(row.markedAt) })
          : t("attendance.take.notMarked")}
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

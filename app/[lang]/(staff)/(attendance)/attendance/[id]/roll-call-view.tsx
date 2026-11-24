"use client";

import { useEffect, useMemo, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, History, MessageSquareText, Plus, Trash2, UserPlus } from "lucide-react";
import type { ActionState } from "@/lib/action";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { Toast, type ToastState } from "@/components/toast";
import { Badge, Card, Empty, btn, input, label } from "@/components/ui";
import { BlockLine } from "@/modules/attendance/components/block-line";
import { StudentChecklist, type ChecklistStudent } from "@/modules/attendance/components/student-checklist";
import { NOTE_MAX, nextMark, progress } from "@/modules/attendance/marking";
import { ROLL_CALL_REFRESH_MS, pollWhileVisible } from "@/modules/attendance/poll";
import type { RollCall, RollCallStudent } from "@/modules/attendance/roll-calls";
import { addStudents, deleteRollCall, removeStudent, saveRollCall, setMark, setNote } from "../actions";

type Mark = { id: number; name: string; color: string; retiredAt: string | null };
type Patch = { markId?: number | null; note?: string | null; removed?: true };
type Row = RollCallStudent & { label: string; removed?: true };

/**
 * Taking a Roll call on a phone (variant A of #83): a sticky header with the progress and Save,
 * then one row per student, A–Z. A pill per active mark sets it, the active pill clears it, and
 * tapping the name steps to the next mark; a small link by the pills opens the student's Roll
 * calls. Each tap is its own Server Action, shown at once and
 * corrected by the page's next render; nothing is kept as a draft. Colleagues may mark the same
 * Roll call: the page refreshes while it is in view, the last write wins per student, and a row
 * someone else marked says who and when. A saved Roll call opens the same way, for corrections,
 * and any Roll call can be deleted from the foot of the page.
 */
export function RollCallView({
  rollCall,
  marks,
  addable,
  viewerId,
}: {
  rollCall: RollCall;
  /** Every mark in list order, retired ones included (old rows may have one). */
  marks: readonly Mark[];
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

  const sorted = useMemo<Row[]>(
    () =>
      rollCall.students
        .map((s) => ({ ...s, label: t("common.sortName", { first: s.firstName, last: s.lastName }) }))
        .sort((a, b) => f.compare(a.label, b.label)),
    [rollCall.students, t, f],
  );
  const [rows, apply] = useOptimistic(sorted, (state: Row[], { studentId, patch }: { studentId: number; patch: Patch }) =>
    state.map((r) => (r.studentId === studentId ? { ...r, ...patch, markedById: viewerId, markedAt: new Date().toISOString() } : r)),
  );
  const shown = rows.filter((r) => !r.removed);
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
              className="h-full transition-[width] duration-200 motion-reduce:transition-none"
              style={{ width: `${(count / stats.total) * 100}%`, backgroundColor: markOf(markId)?.color }}
            />
          ))}
        </div>
      </header>

      <Card>
        {shown.length === 0 ? (
          <Empty>{t("attendance.take.empty")}</Empty>
        ) : (
          <ul className="-my-1 flex flex-col divide-y divide-line">
            {shown.map((r) => {
              const current = markOf(r.markId);
              // A retired mark still on the row gets a pill too, so it can be cleared.
              const pills = current && current.retiredAt !== null ? [...activeMarks, current] : activeMarks;
              return (
                <li key={r.studentId} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5">
                  <button
                    type="button"
                    onClick={() => mark(r.studentId, nextMark(r.markId, marks))}
                    aria-label={t("attendance.take.cycle", { name: r.label, mark: current?.name ?? t("attendance.take.unmarked") })}
                    className="flex min-h-11 min-w-0 flex-1 basis-40 flex-col justify-center rounded-[0.5rem] px-1 text-start hover:bg-sunken/60"
                  >
                    <span className="truncate text-sm font-semibold">{r.label}</span>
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
                          onClick={() => mark(r.studentId, on ? null : m.id)}
                          className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition-colors ${
                            on ? "text-white shadow-[var(--shadow-card)]" : "bg-sunken text-ink hover:bg-line"
                          }`}
                          style={on ? { backgroundColor: m.color } : undefined}
                        >
                          {!on && <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: m.color }} />}
                          {m.name}
                        </button>
                      );
                    })}
                    <Link
                      href={`/attendance/students/${r.studentId}`}
                      title={t("attendance.student.open", { name: r.label })}
                      aria-label={t("attendance.student.open", { name: r.label })}
                      className={`${btn.ghostIcon} min-h-9`}
                    >
                      <History aria-hidden />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setSheet(r.studentId)}
                      title={t("attendance.take.note")}
                      aria-label={`${t("attendance.take.note")}: ${r.label}`}
                      className={`${btn.ghostIcon} min-h-9 ${r.note ? "!text-pine" : ""}`}
                    >
                      <MessageSquareText aria-hidden />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <AddStudents rollCallId={rollCall.id} addable={addable} />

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
          title={t("attendance.student.open", { name: row.label })}
          className="inline-flex max-w-full items-center gap-1 underline decoration-line underline-offset-4 hover:text-pine hover:decoration-current"
        >
          <span className="truncate">{row.label}</span>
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
              className={`min-h-14 rounded-2xl px-3 text-base font-bold transition-colors ${on ? "text-white" : "bg-sunken text-ink hover:bg-line"}`}
              style={on ? { backgroundColor: m.color } : { boxShadow: `inset 0 -3px 0 ${m.color}` }}
            >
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
        onClick={() => window.confirm(t("attendance.take.removeConfirm", { name: row.label })) && onRemove()}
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
function AddStudents({ rollCallId, addable }: { rollCallId: number; addable: readonly ChecklistStudent[] }) {
  const { t } = useI18n();
  const [added, setAdded] = useState(0);
  return (
    <details className="group rounded-[var(--radius-room)] bg-surface shadow-[var(--shadow-card)]">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-sm font-bold">
        <UserPlus aria-hidden className="size-4 text-mute" />
        {t("attendance.take.addStudents")}
      </summary>
      <div className="px-4 pb-4">
        {addable.length === 0 ? (
          <Empty>{t("attendance.take.nobodyToAdd")}</Empty>
        ) : (
          <ActionForm action={addStudents.bind(null, rollCallId)} onSuccess={() => setAdded((n) => n + 1)} className="flex flex-col gap-3">
            <StudentChecklist key={added} students={addable} />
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

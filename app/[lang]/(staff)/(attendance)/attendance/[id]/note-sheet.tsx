"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Trash2 } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { BlockLine } from "@/modules/attendance/components/block-line";
import { NOTE_MAX } from "@/modules/attendance/marking";
import { Tip } from "@/components/ui/tooltip";
import { MarkTiles } from "./mark-tiles";
import { markedLine, type Mark, type Row } from "./roll-call-row";

/**
 * One student's sheet: large mark buttons, Clear mark, the note, who marked it and when. Its
 * title, the student's name, links to their Roll calls for staff (the row's name itself cycles present, absent and unmarked).
 */
export function NoteSheet({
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
      <MarkTiles marks={marks} markId={row.markId} onMark={onMark} />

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

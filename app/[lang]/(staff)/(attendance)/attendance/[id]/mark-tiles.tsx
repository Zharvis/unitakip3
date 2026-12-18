"use client";

import { useI18n } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Toggle } from "@/components/ui/toggle";
import { MarkIcon } from "@/modules/attendance/components/mark-icon";
import type { Mark } from "./roll-call-row";

/**
 * Large mark tiles, two to a line, then Clear mark (off while the student is unmarked). Pressing
 * the tile of the mark the student has clears it.
 */
export function MarkTiles({
  marks,
  markId,
  onMark,
}: {
  marks: readonly Mark[];
  markId: number | null;
  onMark: (markId: number | null) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-2 gap-2">
      {marks.map((m) => {
        const on = markId === m.id;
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
      <Button variant="secondary" onClick={() => onMark(null)} disabled={markId === null} className="min-h-14 rounded-2xl">
        {t("attendance.take.clearMark")}
      </Button>
    </div>
  );
}

/**
 * The other-marks picker (docs/modules/attendance.md, "Roll call mark"): every active mark other
 * than present and absent as a tile, and Clear mark. One tap sets the mark and closes it.
 */
export function OtherMarksPicker({
  name,
  marks,
  markId,
  onMark,
  onClose,
}: {
  name: string;
  /** The active marks other than present and absent, in list order. */
  marks: readonly Mark[];
  markId: number | null;
  onMark: (markId: number | null) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog title={t("attendance.take.otherTitle", { name })} onClose={onClose} swipeToClose>
      <MarkTiles
        marks={marks}
        markId={markId}
        onMark={(id) => {
          onMark(id);
          onClose();
        }}
      />
    </Dialog>
  );
}

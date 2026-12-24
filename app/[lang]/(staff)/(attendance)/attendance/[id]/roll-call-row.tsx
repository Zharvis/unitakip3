"use client";

import { useI18n } from "@/lib/i18n/client";
import { MarkIcon } from "@/modules/attendance/components/mark-icon";
import type { MarkKey } from "@/modules/attendance/lists";
import type { RollCallStudent } from "@/modules/attendance/roll-calls";

export type Mark = { id: number; key: MarkKey | null; name: string; code: string; color: string; onTap: boolean; retiredAt: string | null };
export type Row = RollCallStudent & { name: string; removed?: true };

/**
 * Who last changed a row's mark or note, and when (`time`, formatted). A Prefilled mark (ADR 0009)
 * has no person: staff read that it came from an Exception, a Roll call taker only that it was set
 * automatically (they learn nothing of another student's whereabouts, ADR 0008).
 */
export function markedLine(t: ReturnType<typeof useI18n>["t"], row: Row, staff: boolean, time: string): string {
  if (row.prefilled && row.markedById === null) {
    return t(staff ? "attendance.take.prefilledFromException" : "attendance.take.prefilledAutomatically", { time });
  }
  return t("attendance.take.markedBy", { name: row.markedBy ?? "—", time });
}

/** One student in a read-only Roll call: their name, note and mark, and who marked them. */
export function ReadOnlyRow({ row, mark, staff }: { row: Row; mark: Mark | null; staff: boolean }) {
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

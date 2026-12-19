import { ArrowRight } from "lucide-react";
import type { I18n } from "@/lib/i18n/core";
import { localDayKey } from "@/lib/time";
import { Dot } from "@/components/ui";
import { Tip } from "@/components/ui/tooltip";

/** What a listed Exception shows. */
export type ListedException = {
  startsAt: string;
  endsAt: string;
  title: string;
  note: string | null;
  location: { name: string; color: string | null };
  createdAt?: string;
  creator?: { name: string } | null;
};

/** One row of an Exceptions list: dimmed once `ended`. Put an ExceptionSummary (or an EditableException) in it. */
export function ExceptionRow({ ended = false, children }: { ended?: boolean; children: React.ReactNode }) {
  return <li className={`flex flex-wrap items-center gap-3 py-2 ${ended ? "opacity-50" : ""}`}>{children}</li>;
}

/**
 * A listed Exception: its window, title, location and note, and who added it when known and wanted. Takes
 * `t` and `f`, so server and client components both render it. Under a day heading (`range="day"`)
 * the times leave out that day's date; the end keeps its date when it falls on another day.
 */
export function ExceptionSummary({
  exception: e,
  t,
  f,
  range = "full",
  lead,
  showCreator = true,
}: {
  exception: ListedException;
  t: I18n["t"];
  f: I18n["f"];
  range?: "full" | "day";
  /** Shown first, such as the Student's name. */
  lead?: React.ReactNode;
  /** Whether to show who added it (when the caller may read that). */
  showCreator?: boolean;
}) {
  const day = range === "day";
  const endsSameDay = localDayKey(e.endsAt) === localDayKey(e.startsAt);
  return (
    <>
      {lead}
      <span className="text-xs tabular-nums">
        {day ? f.time(e.startsAt) : f.dateTime(e.startsAt)}
        <ArrowRight className="mx-1 inline size-3 rtl:rotate-180" aria-label={t("students.exceptions.range")} />
        {day && endsSameDay ? f.time(e.endsAt) : f.dateTime(e.endsAt)}
      </span>
      <span className="min-w-0 break-words font-medium">{e.title}</span>
      <span className="inline-flex min-w-0 items-center gap-1">
        <Dot color={e.location.color} />
        <span className="truncate">{e.location.name}</span>
      </span>
      {e.note && <span className="min-w-0 break-words text-mute">{e.note}</span>}
      {showCreator && e.creator && (
        <Tip label={e.createdAt && f.dateTime(e.createdAt)} describe plain>
          <span className="text-xs text-faint">
            {t("students.exceptions.addedBy", { name: e.creator.name })}
          </span>
        </Tip>
      )}
    </>
  );
}

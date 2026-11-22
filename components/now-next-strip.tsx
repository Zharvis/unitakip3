"use client";

import { ComingUpNext } from "@/components/coming-up-next";
import { Badge, Dot } from "@/components/ui";
import type { TimedBlock } from "@/lib/board";
import { useI18n } from "@/lib/i18n/client";

/**
 * One student's "Now … · Next …" line, in the room tint of where they are now. Shared by the
 * staff student page and the student's own uni plan page, so both read the same.
 */
export function NowNextStrip({
  now: current,
  next,
  from,
  timezone,
}: {
  now: TimedBlock | null;
  /** Coming up next (`board.next`): it always has a start. */
  next: (TimedBlock & { startsAt: string }) | null;
  /** The instant shown (ISO). */
  from: string;
  timezone: string;
}) {
  const { t, f } = useI18n();
  const now = current?.block;
  const until = current?.endsAt;
  return (
    <div
      className="room flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm"
      style={{ "--c": now?.color ?? undefined } as React.CSSProperties}
    >
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <span className="font-bold text-mute">{t("next.now")}</span>
        <Dot color={now?.color} />
        <span className="room-ink font-bold">{now?.label}</span>
        {now?.oneOff && <Badge tone="red">{t("board.oneOff")}</Badge>}
        {now?.club && <Badge>{t("board.club")}</Badge>}
        {now?.detail && <span className="text-mute">{now.detail}</span>}
        {now?.place && (
          <span className="inline-flex items-center gap-1 text-mute">
            <Dot color={now.place.color} />
            {now.place.name}
          </span>
        )}
        {until && <span className="text-mute">{t("board.until", { time: f.time(until, timezone) })}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <span className="font-bold text-mute">{t("next.title")}</span>
        {/* ComingUpNext still takes the board's flattened next Block until the board reads through lib/board. */}
        <ComingUpNext
          next={next ? { ...next.block, at: next.startsAt, endsAt: next.endsAt } : undefined}
          from={from}
          timezone={timezone}
        />
      </div>
    </div>
  );
}

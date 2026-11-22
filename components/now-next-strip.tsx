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
  now,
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
  const block = now?.block;
  const until = now?.endsAt;
  return (
    <div
      className="room flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm"
      style={{ "--c": block?.color ?? undefined } as React.CSSProperties}
    >
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <span className="font-bold text-mute">{t("next.now")}</span>
        <Dot color={block?.color} />
        <span className="room-ink font-bold">{block?.label}</span>
        {block?.oneOff && <Badge tone="red">{t("board.oneOff")}</Badge>}
        {block?.club && <Badge>{t("board.club")}</Badge>}
        {block?.detail && <span className="text-mute">{block.detail}</span>}
        {block?.place && (
          <span className="inline-flex items-center gap-1 text-mute">
            <Dot color={block.place.color} />
            {block.place.name}
          </span>
        )}
        {until && <span className="text-mute">{t("board.until", { time: f.time(until, timezone) })}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <span className="font-bold text-mute">{t("next.title")}</span>
        <ComingUpNext next={next} from={from} timezone={timezone} />
      </div>
    </div>
  );
}

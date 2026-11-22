"use client";

import { ArrowRight } from "lucide-react";
import { Badge, Dot } from "@/components/ui";
import type { TimedBlock } from "@/lib/board";
import { useI18n } from "@/lib/i18n/client";

/**
 * "→ Football at 16:00" — where a student goes next (`board.next`). `from` is the instant the
 * board shows; the change gets a "tomorrow" when it falls on the next facility-local day.
 */
export function ComingUpNext({
  next,
  from,
  timezone,
}: {
  next: (TimedBlock & { startsAt: string }) | null;
  from: string;
  timezone: string;
}) {
  const { t, f } = useI18n();
  if (!next) return <span className="text-mute">{t("next.none")}</span>;

  const { block, startsAt, endsAt } = next;
  const time = f.time(startsAt, timezone);
  const tomorrow = f.date(startsAt, timezone) !== f.date(from, timezone);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <ArrowRight className="size-3.5 shrink-0 text-faint rtl:rotate-180" aria-hidden />
      <span>
        {t.rich(tomorrow ? "next.atTomorrow" : "next.at", {
          what: block.label,
          time,
          b: (chunks) => <strong className="font-semibold">{chunks}</strong>,
        })}
      </span>
      {block.club && <Badge>{t("board.club")}</Badge>}
      {block.detail && <span className="text-mute">{block.detail}</span>}
      {block.place && (
        <span className="inline-flex items-center gap-1 text-mute">
          <Dot color={block.place.color} />
          {block.place.name}
        </span>
      )}
      {endsAt && <span className="text-mute">{t("board.until", { time: f.time(endsAt, timezone) })}</span>}
    </span>
  );
}

"use client";

import { ArrowRight } from "lucide-react";
import { Badge, Dot } from "@/components/ui";
import type { NextBlock } from "@/lib/data";
import { useI18n } from "@/lib/i18n/client";

/**
 * "→ Football at 16:00" — where a student goes next. `from` is the instant the board shows;
 * the change gets a "tomorrow" when it falls on the next facility-local day.
 */
export function ComingUpNext({ next, from, timezone }: { next: NextBlock | undefined; from: string; timezone: string }) {
  const { t, f } = useI18n();
  if (!next) return <span className="text-mute">{t("next.none")}</span>;

  const time = f.time(next.at, timezone);
  const tomorrow = f.date(next.at, timezone) !== f.date(from, timezone);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <ArrowRight className="size-3.5 shrink-0 text-faint rtl:rotate-180" aria-hidden />
      <span>
        {t.rich(tomorrow ? "next.atTomorrow" : "next.at", {
          what: next.label,
          time,
          b: (chunks) => <strong className="font-semibold">{chunks}</strong>,
        })}
      </span>
      {next.club && <Badge>{t("board.club")}</Badge>}
      {next.detail && <span className="text-mute">{next.detail}</span>}
      {next.place && (
        <span className="inline-flex items-center gap-1 text-mute">
          <Dot color={next.place.color} />
          {next.place.name}
        </span>
      )}
      {next.endsAt && <span className="text-mute">{t("board.until", { time: f.time(next.endsAt, timezone) })}</span>}
    </span>
  );
}

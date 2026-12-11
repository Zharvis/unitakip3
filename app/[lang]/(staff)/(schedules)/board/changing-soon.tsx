"use client";

import Link from "next/link";
import { useId, useMemo } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import { Card, Dot } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import { changingSoon, type SoonStudent } from "@/modules/schedules/changing-soon";
import { BREAKPOINT, matchesMedia, storedBoolean, useStoredBoolean } from "@/lib/device";
import { studentHref } from "@/lib/routes";

/** The strip's open choice on this device; unset, it is open from the large breakpoint. */
const openStore = storedBoolean("unitakip.changing-soon-open");

type Props<S> = {
  /** The students the board shows, after the Group filter and the search. */
  students: readonly S[];
  locations: readonly { id: number; name: string; color: string | null }[];
  instant: string;
};

/**
 * Changing soon: who moves on within the hour after the shown instant, grouped by time and where
 * they go. Nothing renders when nobody does. Collapses to a one-line count.
 */
export function ChangingSoon<S extends SoonStudent & { id: number; publicId: string }>({ students, locations, instant }: Props<S>) {
  const { t, f } = useI18n();
  const id = useId();
  // Unknown (null) on the server and while hydrating; the breakpoint decides in CSS meanwhile.
  const open = useStoredBoolean(openStore, BREAKPOINT.lg);
  const groups = useMemo(
    () => changingSoon({ students, locations, instant, compare: f.compare }),
    [students, locations, instant, f],
  );
  if (groups.length === 0) return null;

  const count = groups.reduce((n, g) => n + g.students.length, 0);
  const color = (locationId: number) => locations.find((l) => l.id === locationId)?.color;
  // Unknown until hydrated: the list shows from the large breakpoint only, as it will afterwards.
  const listClass = open === null ? "hidden lg:flex" : open ? "flex" : "hidden";

  return (
    <Card className="!p-0" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>
        <Button
          onClick={() => openStore.write(!(open ?? matchesMedia(BREAKPOINT.lg)))}
          aria-expanded={open ?? undefined}
          aria-controls={`${id}-list`}
          className="flex min-h-11 w-full cursor-pointer items-center gap-x-2 rounded-[var(--radius-room)] px-4 py-2 text-start text-sm"
        >
          {/* Wraps rather than truncates: the count is the point of the collapsed line. */}
          <span className="flex min-w-0 flex-wrap gap-x-2">
            <span className="font-bold">{t("board.changingSoon.title")}</span>
            <span className="text-mute">{t("board.changingSoon.count", { count })}</span>
          </span>
          <ChevronDown
            className={`ms-auto size-4 shrink-0 text-mute transition-transform motion-reduce:transition-none ${
              open === null ? "lg:rotate-180" : open ? "rotate-180" : ""
            }`}
            aria-hidden
          />
        </Button>
      </h2>
      <ul id={`${id}-list`} className={`${listClass} flex-col gap-2 px-4 pb-3 text-sm`}>
        {groups.map((g) => (
          <li key={`${g.startsAt}-${g.locationId}-${g.label}`} className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-bold">{f.time(g.startsAt)}</span>
            <ArrowRight className="size-3.5 shrink-0 text-mute rtl:rotate-180" aria-hidden />
            <span className="flex min-w-0 items-center gap-1.5 font-semibold">
              <Dot color={color(g.locationId)} />
              <span className="truncate">{g.destination || g.label}</span>
            </span>
            {/* The colon sits tight against whatever comes before it, as in running text. */}
            {g.destination && g.label !== g.destination && <span className="text-mute">· {g.label}</span>}
            <span className="-ms-1.5 text-mute" aria-hidden>
              :
            </span>
            <span className="min-w-0">
              {f.list(
                g.students.map((s) => (
                  <Link key={s.id} href={studentHref(s.publicId)} className="hover:underline">
                    {s.name}
                  </Link>
                )),
              )}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

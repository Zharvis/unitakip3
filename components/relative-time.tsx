"use client";

import { useSyncExternalStore } from "react";
import { useI18n } from "@/lib/i18n/client";
import { elapsed } from "@/lib/time";
import { Tip } from "@/components/ui/tooltip";

const TICK_MS = 30_000;

/** The clock, to the last half minute, so a "5 min ago" moves on while the page stays open. */
function subscribe(onTick: () => void) {
  const id = setInterval(onTick, TICK_MS);
  return () => clearInterval(id);
}
const tick = () => Math.floor(Date.now() / TICK_MS) * TICK_MS;

/**
 * When `iso` happened, as "5 min ago" (the date and time in its tooltip) for the past week, and
 * as the date and time before that. `now` is the instant the server rendered the page, so the
 * first render matches it; without one the server and the first render show the date and time.
 */
export function RelativeTime({ iso, now, format }: { iso: string; now?: string; format?: (text: string) => string }) {
  const { t, f } = useI18n();
  const at = useSyncExternalStore(subscribe, tick, () => (now ? new Date(now).getTime() : null));
  const absolute = f.dateTime(iso);
  const ago = at === null ? null : elapsed(iso, new Date(at));
  const text = ago ? t(`common.ago.${ago.unit}`, { n: ago.n }) : absolute;
  const time = <time dateTime={iso}>{format ? format(text) : text}</time>;
  return ago ? (
    <Tip label={absolute} describe>
      {time}
    </Tip>
  ) : (
    time
  );
}

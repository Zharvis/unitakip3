"use client";

import Link from "next/link";
import { useId, useMemo, useSyncExternalStore } from "react";
import { ChevronDown } from "lucide-react";
import { Dot } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { changingSoon, type SoonStudent } from "@/lib/changing-soon";

/** The `lg` breakpoint: expanded by default from here, collapsed below. */
const LARGE = "(width >= 64rem)";
const OPEN_KEY = "unitakip.changing-soon-open";

/** The strip's open choice on this device: localStorage when it works, memory when it doesn't. */
let openMemory: boolean | null = null;
const openListeners = new Set<() => void>();
function readStored(): boolean | null {
  try {
    const v = localStorage.getItem(OPEN_KEY);
    return v === null ? null : v === "1";
  } catch {
    return openMemory;
  }
}
function writeOpen(next: boolean) {
  openMemory = next;
  try {
    localStorage.setItem(OPEN_KEY, next ? "1" : "0");
  } catch {}
  openListeners.forEach((l) => l());
}
function subscribeOpen(cb: () => void) {
  const mq = window.matchMedia(LARGE);
  openListeners.add(cb);
  mq.addEventListener("change", cb);
  return () => {
    openListeners.delete(cb);
    mq.removeEventListener("change", cb);
  };
}
/**
 * Whether the strip is open: the stored choice, else open from the large breakpoint. On the server
 * (and while hydrating) it is unknown, and the breakpoint decides in CSS.
 */
const useOpen = () =>
  useSyncExternalStore<boolean | null>(
    subscribeOpen,
    () => readStored() ?? window.matchMedia(LARGE).matches,
    () => null,
  );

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
export function ChangingSoon<S extends SoonStudent & { id: number }>({ students, locations, instant }: Props<S>) {
  const { t, f } = useI18n();
  const id = useId();
  const open = useOpen();
  const groups = useMemo(
    () => changingSoon({ students, locations, instant, compare: f.compare }),
    [students, locations, instant, f],
  );
  if (groups.length === 0) return null;

  const count = groups.reduce((n, g) => n + g.students.length, 0);
  const color = (locationId: number) => locations.find((l) => l.id === locationId)?.color;
  const today = f.date(instant);
  // Unknown until hydrated: the list shows from the large breakpoint only, as it will afterwards.
  const listClass = open === null ? "hidden lg:flex" : open ? "flex" : "hidden";

  return (
    <section
      className="rounded-[var(--radius-room)] bg-surface shadow-[var(--shadow-card)]"
      aria-labelledby={`${id}-title`}
    >
      <h2 id={`${id}-title`}>
        <button
          type="button"
          onClick={() => writeOpen(!(open ?? window.matchMedia(LARGE).matches))}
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
        </button>
      </h2>
      <ul id={`${id}-list`} className={`${listClass} flex-col gap-2 px-4 pb-3 text-sm`}>
        {groups.map((g) => (
          <li key={`${g.startsAt}-${g.locationId}-${g.label}`} className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-bold">
              {f.date(g.startsAt) === today
                ? f.time(g.startsAt)
                : t("board.changingSoon.tomorrow", { time: f.time(g.startsAt) })}
            </span>
            <span className="text-mute" aria-hidden>
              →
            </span>
            <span className="flex min-w-0 items-center gap-1.5 font-semibold">
              <Dot color={color(g.locationId)} />
              <span className="truncate">{g.destination || g.label}</span>
            </span>
            {g.destination && g.label !== g.destination && <span className="text-mute">· {g.label}</span>}
            <span className="text-mute" aria-hidden>
              :
            </span>
            <span className="min-w-0">
              {g.students.map((s, i) => (
                <span key={s.id}>
                  {i > 0 && ", "}
                  <Link href={`/students/${s.id}`} className="hover:underline">
                    {s.name}
                  </Link>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { LoaderCircle, Search } from "lucide-react";
import { Badge, Dot, btn, input } from "@/components/ui";
import { DateInput } from "@/components/date-time-inputs";
import { ComingUpNext } from "@/components/coming-up-next";
import type { NextBlock } from "@/lib/data";
import { useI18n } from "@/lib/i18n/client";

export type BoardStudent = {
  id: number;
  name: string;
  outsidePaused: boolean;
  locationId: number | null;
  title: string | null;
  source: "exception" | "uni_plan" | "group" | "default";
  groupName: string | null;
  groupColor: string | null;
  startsAt: string | null;
  endsAt: string | null;
  /** Where they go next; undefined when nothing changes before the end of tomorrow. */
  next: NextBlock | undefined;
};

type BoardLocation = {
  id: number;
  name: string;
  kind: "internal" | "external";
  color: string | null;
  isFacility: boolean;
};

type Props = {
  students: BoardStudent[];
  locations: BoardLocation[];
  timezone: string;
  instant: string;
  /** Facility-local "YYYY-MM-DDTHH:mm" of the shown instant. */
  localValue: string;
  isLive: boolean;
  holidayMode: boolean;
  seasonName: string | null;
};

const REFRESH_MS = 60_000;

export function BoardView(props: Props) {
  const { students, locations, timezone, instant, isLive, holidayMode, seasonName } = props;
  const { t, f } = useI18n();
  const [query, setQuery] = useState("");

  const columns = useMemo(() => {
    const q = f.lower(query.trim());
    const visible = q
      ? students.filter((s) => f.lower(s.name).includes(q))
      : students;

    const byLocation = new Map<number | "none", BoardStudent[]>();
    for (const s of visible) {
      const key = s.locationId ?? "none";
      byLocation.set(key, [...(byLocation.get(key) ?? []), s]);
    }
    for (const list of byLocation.values()) list.sort((a, b) => f.compare(a.name, b.name));

    // External places first, then internal, the facility last.
    const order = (l: BoardLocation) => (l.isFacility ? 2 : l.kind === "external" ? 0 : 1);
    const cols = [...locations]
      .sort((a, b) => order(a) - order(b) || f.compare(a.name, b.name))
      .map((l) => ({ location: l, students: byLocation.get(l.id) ?? [] }))
      .filter((c) => c.students.length > 0 || c.location.isFacility);

    const unplaced = byLocation.get("none");
    return { cols, unplaced, total: visible.length };
  }, [students, locations, query, f]);

  return (
    <div className="flex flex-col gap-4">
      <TimeControls {...props} />

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {holidayMode && <Badge tone="amber">{t("board.holidayMode")}</Badge>}
        <Badge>{t("board.season", { name: seasonName ?? t("common.none") })}</Badge>
        <span className="text-slate-500">
          {t("board.summary", { count: columns.total, when: isLive ? t("board.live") : f.dateTime(instant, timezone) })}
        </span>
        <label className="relative ms-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 start-2.5 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            type="search"
            placeholder={t("board.searchPlaceholder")}
            aria-label={t("board.searchLabel")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={`${input} w-full ps-8`}
          />
        </label>
      </div>

      {columns.unplaced && (
        <p className="rounded-md bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {t.rich("board.noFacility", {
            count: columns.unplaced.length,
            link: (chunks) => (
              <Link href="/locations" className="underline">
                {chunks}
              </Link>
            ),
          })}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {columns.cols.map(({ location, students }) => (
          <section
            key={location.id}
            className="flex flex-col rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          >
            <header
              className="flex items-center gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-800"
              style={{ borderTop: `4px solid ${location.color ?? "#94a3b8"}`, borderRadius: "0.5rem 0.5rem 0 0" }}
            >
              <h2 className="font-semibold">{location.name}</h2>
              <span className="text-xs text-slate-500">
                {location.isFacility ? t("location.role.facility") : t(`location.kind.${location.kind}`)}
              </span>
              <span className="ms-auto rounded-full bg-slate-100 px-2 text-sm font-medium dark:bg-slate-800">
                {f.number(students.length)}
              </span>
            </header>
            <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
              {students.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">{t("board.nobodyHere")}</li>}
              {students.map((s) => (
                <StudentRow key={s.id} s={s} timezone={timezone} instant={instant} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function StudentRow({ s, timezone, instant }: { s: BoardStudent; timezone: string; instant: string }) {
  const { t, f } = useI18n();
  const popupId = `next-${s.id}`;
  return (
    <li className="px-3 py-2">
      <div className="flex items-center gap-2">
        {/* "Coming up next" stays out of the list: it pops up on hover or keyboard focus. */}
        <span className="group relative">
          <Link href={`/students/${s.id}`} className="font-medium hover:underline" aria-describedby={popupId}>
            {s.name}
          </Link>
          <span
            id={popupId}
            role="tooltip"
            className="pointer-events-none invisible absolute start-0 top-full z-20 mt-1 w-max max-w-72 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs opacity-0 shadow-lg transition-opacity delay-150 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100 dark:border-slate-700 dark:bg-slate-800"
          >
            <span className="mb-0.5 block text-[0.65rem] font-medium tracking-wide text-slate-500 uppercase">
              {t("next.title")}
            </span>
            <ComingUpNext next={s.next} from={instant} timezone={timezone} />
          </span>
        </span>
        {s.outsidePaused && <Badge tone="amber">{t("common.paused")}</Badge>}
      </div>
      {s.source !== "default" && (
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
          {s.source === "exception" && <Badge tone="red">{t("board.oneOff")}</Badge>}
          {s.source === "group" && (
            <span className="inline-flex items-center gap-1">
              <Dot color={s.groupColor} />
              {s.groupName}
            </span>
          )}
          {s.title && s.title !== s.groupName && <span>{s.title}</span>}
          {s.endsAt && <span>{t("board.until", { time: f.time(s.endsAt, timezone) })}</span>}
        </div>
      )}
    </li>
  );
}

/** Date picker + time-of-day slider. Live mode auto-refreshes every minute. */
function TimeControls({ localValue, isLive }: Props) {
  const { t, f } = useI18n();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [date, time] = localValue.split("T");
  const [minutes, setMinutes] = useState(toMinutes(time));
  const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Keep the slider in sync when the server-rendered instant changes (e.g. live refresh).
  const [prevLocal, setPrevLocal] = useState(localValue);
  if (prevLocal !== localValue) {
    setPrevLocal(localValue);
    setMinutes(toMinutes(time));
  }

  useEffect(() => {
    if (!isLive) return;
    const id = setInterval(() => router.refresh(), REFRESH_MS);
    const onFocus = () => router.refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [isLive, router]);

  const go = (nextDate: string, nextMinutes: number) => {
    startTransition(() => router.replace(`/?at=${nextDate}T${fromMinutes(nextMinutes)}`, { scroll: false }));
  };

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
      <button
        type="button"
        onClick={() => startTransition(() => router.replace("/", { scroll: false }))}
        className={isLive ? btn.primary : btn.secondary}
      >
        <span className={`size-2 rounded-full ${isLive ? "animate-pulse bg-green-400" : "bg-slate-400"}`} />
        {t("board.now")}
      </button>
      <DateInput
        value={date}
        onValue={(iso) => iso && iso !== date && go(iso, minutes)}
        className={input}
        aria-label={t("board.date")}
      />
      <input
        type="range"
        min={0}
        max={24 * 60 - 15}
        step={15}
        value={minutes}
        onChange={(e) => {
          const m = Number(e.target.value);
          setMinutes(m);
          clearTimeout(debounce.current);
          debounce.current = setTimeout(() => go(date, m), 250);
        }}
        className="min-w-40 flex-1 accent-slate-900 dark:accent-slate-100"
        aria-label={t("board.timeOfDay")}
        aria-valuetext={f.clock(fromMinutes(minutes))}
      />
      <span className={`${f.is12h ? "w-24" : "w-14"} text-end font-mono text-lg tabular-nums`}>{f.clock(fromMinutes(minutes))}</span>
      {pending && <LoaderCircle className="size-4 animate-spin text-slate-500" aria-label={t("board.updating")} />}
    </div>
  );
}

function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function fromMinutes(total: number) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

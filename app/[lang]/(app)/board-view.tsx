"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { LoaderCircle, Search } from "lucide-react";
import { Badge, Dot, Notice, btn, input } from "@/components/ui";
import { DateInput } from "@/components/date-time-inputs";
import { NameCard } from "@/components/name-card";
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

type Room = { location: BoardLocation; students: BoardStudent[] };

const REFRESH_MS = 60_000;

export function BoardView(props: Props) {
  const { students, locations, timezone, instant, isLive, holidayMode, seasonName } = props;
  const { t, f } = useI18n();
  const [query, setQuery] = useState("");

  const board = useMemo(() => {
    const q = f.lower(query.trim());
    const visible = q ? students.filter((s) => f.lower(s.name).includes(q)) : students;

    const byLocation = new Map<number | "none", BoardStudent[]>();
    for (const s of visible) {
      const key = s.locationId ?? "none";
      byLocation.set(key, [...(byLocation.get(key) ?? []), s]);
    }
    for (const list of byLocation.values()) list.sort((a, b) => f.compare(a.name, b.name));

    // External places first, then internal, the facility last.
    const order = (l: BoardLocation) => (l.isFacility ? 2 : l.kind === "external" ? 0 : 1);
    const rooms: Room[] = [...locations]
      .sort((a, b) => order(a) - order(b) || f.compare(a.name, b.name))
      .map((l) => ({ location: l, students: byLocation.get(l.id) ?? [] }))
      // While searching only rooms with a match stay; otherwise every room shows, empty ones quietly.
      .filter((r) => r.students.length > 0 || !q);

    // The fullest room gets the big column, so room size follows headcount.
    const main = rooms.reduce<Room | undefined>((a, r) => (!a || r.students.length > a.students.length ? r : a), undefined);
    return {
      main,
      // Occupied rooms by headcount, then empty ones.
      side: rooms.filter((r) => r !== main && r.students.length > 0).sort((a, b) => b.students.length - a.students.length),
      empty: rooms.filter((r) => r !== main && r.students.length === 0),
      unplaced: byLocation.get("none"),
      visible,
      q,
    };
  }, [students, locations, query, f]);

  const single = board.q && board.visible.length === 1 ? board.visible[0] : undefined;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <TimeControls {...props} />
        <label className="relative w-full lg:w-64">
          <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input
            type="search"
            placeholder={t("board.searchPlaceholder")}
            aria-label={t("board.searchLabel")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={`${input} w-full rounded-full ps-9`}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm text-mute">
        {holidayMode && <Badge tone="amber">{t("board.holidayMode")}</Badge>}
        <span className="rounded-full bg-surface px-2.5 py-0.5 font-bold text-ink shadow-[var(--shadow-card)]">
          {t("board.season", { name: seasonName ?? t("common.none") })}
        </span>
        <span>
          {t("board.summary", {
            count: board.visible.length,
            when: isLive ? t("board.live") : f.dateTime(instant, timezone),
          })}
        </span>
      </div>

      {board.unplaced && (
        <Notice>
          {t.rich("board.noFacility", {
            count: board.unplaced.length,
            link: (chunks) => (
              <Link href="/locations" className="underline">
                {chunks}
              </Link>
            ),
          })}
        </Notice>
      )}

      {single && (
        <Answer
          s={single}
          location={locations.find((l) => l.id === single.locationId)}
          timezone={timezone}
          instant={instant}
        />
      )}

      {board.q && board.visible.length === 0 && (
        <p className="rounded-[var(--radius-room)] bg-surface px-4 py-6 text-center text-sm text-mute shadow-[var(--shadow-card)]">
          {t("board.noMatch", { query: query.trim() })}
        </p>
      )}

      {board.main && (
        // Phone: occupied rooms, then the fullest room, then empty rooms.
        // From lg: the fullest room on the left; on the right, occupied rooms full-width by
        // headcount, then empty rooms as a quiet two-up group.
        <div
          className={`grid items-start gap-4 ${board.side.length || board.empty.length ? "lg:grid-cols-[1.55fr_1fr]" : ""}`}
        >
          {(board.side.length > 0 || board.empty.length > 0) && (
            <div className="contents lg:col-start-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-4">
              {board.side.map((r) => (
                <div key={r.location.id} className="order-1 lg:order-none">
                  <RoomView room={r} timezone={timezone} instant={instant} />
                </div>
              ))}
              {board.empty.length > 0 && (
                <div className="order-3 grid gap-2 sm:grid-cols-2 lg:order-none">
                  {board.empty.map((r) => (
                    <RoomView key={r.location.id} room={r} timezone={timezone} instant={instant} />
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="order-2 lg:order-none lg:col-start-1 lg:row-start-1">
            <RoomView room={board.main} timezone={timezone} instant={instant} />
          </div>
        </div>
      )}
    </div>
  );
}

function RoomView({ room, timezone, instant }: { room: Room; timezone: string; instant: string }) {
  const { t, f } = useI18n();
  const { location, students } = room;
  if (students.length === 0)
    return (
      <section
        className="room room-quiet flex items-center gap-2 px-4 py-2.5"
        style={{ "--c": location.color ?? undefined } as React.CSSProperties}
        aria-label={location.name}
      >
        <Dot color={location.color} />
        <h2 className="truncate text-sm font-bold">{location.name}</h2>
        <span className="truncate text-xs text-mute">{t("board.nobodyHere")}</span>
        <span className="ms-auto text-base leading-none font-bold text-faint">{f.number(0)}</span>
      </section>
    );
  return (
    <section
      className="room p-3.5"
      style={{ "--c": location.color ?? undefined } as React.CSSProperties}
      aria-label={location.name}
    >
      <header className="flex items-baseline gap-2 px-1 pb-3">
        <h2 className="room-ink truncate text-base font-bold">{location.name}</h2>
        <span className="shrink-0 text-xs font-semibold text-mute">
          {location.isFacility ? t("location.role.facility") : t(`location.kind.${location.kind}`)}
        </span>
        <span className="room-ink ms-auto text-[1.625rem] leading-none font-bold">{f.number(students.length)}</span>
      </header>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.25rem,1fr))] gap-2">
        {students.map((s) => (
          <li key={s.id} className="grid">
            <StudentCard s={s} timezone={timezone} instant={instant} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Why the student is where they are: one-off title, group, or uni plan. Empty at the default location. */
function Reason({ s }: { s: BoardStudent }) {
  const { t } = useI18n();
  if (s.source === "default") return null;
  if (s.source === "group")
    return (
      <>
        <Dot color={s.groupColor} />
        <span className="truncate">{s.title && s.title !== s.groupName ? `${s.groupName} · ${s.title}` : s.groupName}</span>
      </>
    );
  if (s.source === "uni_plan") return <span className="truncate">{s.title ?? t("students.uniPlan")}</span>;
  return <span className="truncate">{s.title}</span>;
}

function NextLine({ next, timezone, instant }: { next: NextBlock | undefined; timezone: string; instant: string }) {
  const { t, f } = useI18n();
  if (!next) return null;
  const tomorrow = f.date(next.at, timezone) !== f.date(instant, timezone);
  return (
    <>
      <span className="sr-only">{t("next.title")}:</span>
      <Dot color={next.locationColor} />
      <span className="truncate">
        {t(tomorrow ? "next.shortTomorrow" : "next.short", { time: f.time(next.at, timezone), what: next.label })}
      </span>
    </>
  );
}

function Tags({ s }: { s: BoardStudent }) {
  const { t } = useI18n();
  return (
    <>
      {s.source === "exception" && <Badge tone="red">{t("board.oneOff")}</Badge>}
      {s.outsidePaused && <Badge tone="amber">{t("common.paused")}</Badge>}
    </>
  );
}

function StudentCard({ s, timezone, instant }: { s: BoardStudent; timezone: string; instant: string }) {
  const { t, f } = useI18n();
  return (
    <NameCard
      name={s.name}
      href={`/students/${s.id}`}
      tags={<Tags s={s} />}
      detail={<Reason s={s} />}
      time={s.endsAt ? t("board.untilTime", { time: f.time(s.endsAt, timezone) }) : undefined}
      footer={<NextLine next={s.next} timezone={timezone} instant={instant} />}
    />
  );
}

/** A search that narrows to one student answers in full: where, why, until, and what's next. */
function Answer({
  s,
  location,
  timezone,
  instant,
}: {
  s: BoardStudent;
  location: BoardLocation | undefined;
  timezone: string;
  instant: string;
}) {
  const { t, f } = useI18n();
  return (
    <section
      className="room flex flex-col gap-2 p-4 sm:p-5"
      style={{ "--c": location?.color ?? undefined } as React.CSSProperties}
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/students/${s.id}`} className="text-xl font-bold hover:underline">
          {s.name}
        </Link>
        <Tags s={s} />
      </div>
      <p className="room-ink text-[1.625rem] leading-tight font-bold">{location?.name ?? "—"}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-mute">
        <span className="flex min-w-0 items-center gap-1.5">
          <Reason s={s} />
        </span>
        {s.endsAt && <span className="font-bold text-ink">{t("board.untilTime", { time: f.time(s.endsAt, timezone) })}</span>}
      </div>
      <div className="text-sm">
        <ComingUpNext next={s.next} from={instant} timezone={timezone} />
      </div>
    </section>
  );
}

/** Clock, Now, date picker and time-of-day slider. Live mode auto-refreshes every minute. */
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
    <div className="flex min-w-0 flex-[1_1_36rem] flex-wrap items-center gap-x-4 gap-y-3">
      <div className="min-w-0">
        <p className={`${f.is12h ? "min-w-[6.5ch]" : "min-w-[4.5ch]"} text-[1.75rem] leading-none font-bold tracking-[-0.01em]`}>
          {f.clock(fromMinutes(minutes))}
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-[0.8125rem] font-semibold text-mute">
          {f.weekday(isoWeekday(date), "long")}, {f.isoDate(date)}
          {pending && <LoaderCircle className="size-3.5 animate-spin" aria-label={t("board.updating")} />}
        </p>
      </div>
      <button
        type="button"
        onClick={() => startTransition(() => router.replace("/", { scroll: false }))}
        className={isLive ? btn.primary : btn.secondary}
        aria-pressed={isLive}
      >
        <span className={`size-2 rounded-full ${isLive ? "animate-pulse bg-live" : "bg-faint"}`} aria-hidden />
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
        className="range min-w-40 flex-1"
        style={{ "--fill": `${(minutes / (24 * 60 - 15)) * 100}%` } as React.CSSProperties}
        aria-label={t("board.timeOfDay")}
        aria-valuetext={f.clock(fromMinutes(minutes))}
      />
    </div>
  );
}

/** "YYYY-MM-DD" -> 1 (Mon) … 7 (Sun). */
function isoWeekday(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
}

function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function fromMinutes(total: number) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

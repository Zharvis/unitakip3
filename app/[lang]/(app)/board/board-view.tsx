"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { ChevronDown, LoaderCircle, X } from "lucide-react";
import { Badge, Dot, Notice, btn, input } from "@/components/ui";
import { DateInput } from "@/components/date-time-inputs";
import { NameCard } from "@/components/name-card";
import { ComingUpNext } from "@/components/coming-up-next";
import type { Block } from "@/lib/block";
import type { NextBlock } from "@/lib/data";
import { useI18n } from "@/lib/i18n/client";
import { useShellSearch } from "@/components/app-shell";
import { arrangeRooms, type LocationRole, type Room } from "@/lib/board-rooms";
import { DayPreview, DayPreviewProvider, type BoardDays } from "./day-preview";

export type BoardStudent = {
  id: number;
  name: string;
  outsidePaused: boolean;
  locationId: number | null;
  /** The Groups the student is currently a member of, for the Group filter. */
  groupIds: number[];
  /** What the board shows for where they are now. */
  block: Block;
  startsAt: string | null;
  endsAt: string | null;
  /** Where they go next; undefined when nothing changes before the end of tomorrow. */
  next: NextBlock | undefined;
};

type BoardLocation = {
  id: number;
  name: string;
  color: string | null;
  role: LocationRole;
};

type BoardGroup = { id: number; name: string; color: string | null };

type Props = {
  students: BoardStudent[];
  locations: BoardLocation[];
  /** Every Group, for the Group filter's select. */
  groups: BoardGroup[];
  /** The Group filter from the URL; null shows every student. */
  groupId: number | null;
  timezone: string;
  instant: string;
  /** Facility-local "YYYY-MM-DDTHH:mm" of the shown instant. */
  localValue: string;
  isLive: boolean;
  holidayMode: boolean;
  seasonName: string | null;
  /** Every student's blocks on the shown day, streamed after the board for the card previews. */
  days: Promise<BoardDays>;
};

type BoardRoom = Room<BoardLocation, BoardStudent>;

const REFRESH_MS = 60_000;
/** A live board that has not updated for this long says so: two missed refreshes and some slack. */
const STALE_MS = 150_000;

/** The board's URL for a shown time (null: live) and a Group filter (null: everyone). */
function boardHref(at: string | null, group: number | null) {
  const params = [at && `at=${at}`, group !== null && `group=${group}`].filter(Boolean);
  return params.length ? `/board?${params.join("&")}` : "/board";
}

export function BoardView(props: Props) {
  const { students, locations, groups, timezone, instant, isLive, holidayMode, seasonName, days } = props;
  const { t, f } = useI18n();
  const router = useRouter();
  // The search lives in the top bar; the board filters by it and owns what Enter does.
  const { query, registerSubmit } = useShellSearch();

  const filter = useGroupFilter(props.groupId, isLive ? null : props.localValue);

  const board = useMemo(
    () => arrangeRooms({ locations, students, query, groupId: filter.groupId, compare: f.compare }),
    [students, locations, query, filter.groupId, f],
  );

  const single = board.searching && board.visible.length === 1 ? board.visible[0] : undefined;
  useEffect(
    () =>
      registerSubmit(() => {
        if (single) router.push(`/students/${single.id}`);
      }),
    [registerSubmit, single, router],
  );
  const travel = useTimeTravel(props.localValue, filter.groupId);
  const live = useLiveRefresh(isLive, instant);
  const preview = useMemo(() => ({ days, timezone, instant }), [days, timezone, instant]);

  return (
    <DayPreviewProvider value={preview}>
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <TimeControls travel={travel} isLive={isLive} stale={live.stale} />
      </div>

      {live.stale && (
        <TimeNotice action={t("board.retry")} onAction={live.retry} pending={live.retrying}>
          {t("board.stale", { time: f.time(instant, timezone) })}
        </TimeNotice>
      )}

      {!isLive && (
        <TimeNotice action={t("board.backToNow")} onAction={travel.goLive}>
          {t("board.notLive", { when: f.dateTime(instant, timezone) })}
        </TimeNotice>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm text-mute">
        {holidayMode && <Badge tone="amber">{t("board.holidayMode")}</Badge>}
        <span className="rounded-full bg-surface px-2.5 py-0.5 font-bold text-ink shadow-[var(--shadow-card)]">
          {t("board.season", { name: seasonName ?? t("common.none") })}
        </span>
        <GroupFilter groups={groups} filter={filter} />
        <span>
          {isLive && !live.stale
            ? t("board.summaryLive", { count: board.visible.length, time: f.time(instant, timezone) })
            : t("board.summaryAt", { count: board.visible.length })}
        </span>
      </div>

      {/* While a new time loads, the rooms still show the old one: dim them until it arrives. */}
      <div
        className={`flex flex-col gap-4 transition-opacity duration-200 ${travel.busy ? "opacity-50" : ""}`}
        aria-busy={travel.busy}
      >
        {board.unplaced && (
          <Notice>
            {t.rich("board.noFacility", {
              count: board.unplaced.length,
              link: (chunks) => (
                <Link href="/settings#locations" className="underline">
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

        {board.searching && board.visible.length === 0 && (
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
                  // As many columns as fit at a width that keeps the room name whole.
                  <div className="order-3 grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-2 lg:order-none">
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
    </div>
    </DayPreviewProvider>
  );
}

/** An amber notice about the shown time, with the one action that fixes it. */
function TimeNotice({
  children,
  action,
  onAction,
  pending = false,
}: {
  children: React.ReactNode;
  action: string;
  onAction: () => void;
  pending?: boolean;
}) {
  return (
    <Notice tone="amber">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {children}
        <button type="button" onClick={onAction} className={btn.secondary}>
          {pending && <LoaderCircle className="motion-safe:animate-spin" aria-hidden />}
          {action}
        </button>
      </span>
    </Notice>
  );
}

function RoomView({ room, timezone, instant }: { room: BoardRoom; timezone: string; instant: string }) {
  const { t, f } = useI18n();
  const { location, students } = room;
  if (students.length === 0)
    return (
      <section
        className="room room-quiet @container flex items-center gap-2 px-4 py-2.5"
        style={{ "--c": location.color ?? undefined } as React.CSSProperties}
        aria-label={location.name}
      >
        <Dot color={location.color} />
        <h2 className="truncate text-sm font-bold">{location.name}</h2>
        {/* The name comes first: "nobody here" only shows where there is room beside it. */}
        <span className="hidden min-w-0 truncate text-xs text-mute @[17rem]:inline">{t("board.nobodyHere")}</span>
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

/**
 * Why the student is where they are: the block's label and detail. The card already sits in the
 * block's location, so the place is left out, and the default block shows nothing.
 */
function Reason({ s }: { s: BoardStudent }) {
  const { block } = s;
  if (block.source === "default") return null;
  return (
    <>
      {block.source === "group" && <Dot color={block.color} />}
      <span className="truncate">{labelWithDetail(block)}</span>
    </>
  );
}

/** "Football · Training": a one-line label. */
function labelWithDetail(block: Block) {
  return block.detail ? `${block.label} · ${block.detail}` : block.label;
}

function NextLine({ next, timezone, instant }: { next: NextBlock | undefined; timezone: string; instant: string }) {
  const { t, f } = useI18n();
  if (!next) return null;
  const tomorrow = f.date(next.at, timezone) !== f.date(instant, timezone);
  return (
    <>
      <span className="sr-only">{t("next.title")}:</span>
      <Dot color={next.color} />
      <span className="truncate">
        {t(tomorrow ? "next.shortTomorrow" : "next.short", { time: f.time(next.at, timezone), what: labelWithDetail(next) })}
      </span>
    </>
  );
}

function Tags({ s }: { s: BoardStudent }) {
  const { t } = useI18n();
  return (
    <>
      {s.block.oneOff && <Badge tone="red">{t("board.oneOff")}</Badge>}
      {s.outsidePaused && <Badge tone="amber">{t("common.paused")}</Badge>}
    </>
  );
}

function StudentCard({ s, timezone, instant }: { s: BoardStudent; timezone: string; instant: string }) {
  const { t, f } = useI18n();
  return (
    <DayPreview studentId={s.id}>
      {(describedBy) => (
        <NameCard
          name={s.name}
          href={`/students/${s.id}`}
          describedBy={describedBy}
          tags={<Tags s={s} />}
          detail={<Reason s={s} />}
          time={s.endsAt ? t("board.untilTime", { time: f.time(s.endsAt, timezone) }) : undefined}
          footer={<NextLine next={s.next} timezone={timezone} instant={instant} />}
        />
      )}
    </DayPreview>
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

type TimeTravel = ReturnType<typeof useTimeTravel>;

/**
 * The shown time: the date and slider position, navigation to another instant, and whether the
 * rooms are behind the clock (the slider moved, or the new instant is still loading).
 */
function useTimeTravel(localValue: string, groupId: number | null) {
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

  const go = (nextDate: string, nextMinutes: number) => {
    startTransition(() => router.replace(boardHref(`${nextDate}T${fromMinutes(nextMinutes)}`, groupId), { scroll: false }));
  };

  return {
    date,
    minutes,
    pending,
    busy: pending || minutes !== toMinutes(time),
    scrub: (m: number) => {
      setMinutes(m);
      clearTimeout(debounce.current);
      debounce.current = setTimeout(() => go(date, m), 250);
    },
    pickDate: (iso: string) => iso !== date && go(iso, minutes),
    goLive: () => {
      clearTimeout(debounce.current);
      startTransition(() => router.replace(boardHref(null, groupId), { scroll: false }));
    },
  };
}

type GroupFilterState = ReturnType<typeof useGroupFilter>;

/**
 * The Group filter: the selected Group, kept in the URL next to the shown time (`at`, null when
 * live). The board narrows at once; the URL follows in the background.
 */
function useGroupFilter(groupId: number | null, at: string | null) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [selected, setSelected] = useOptimistic(groupId);
  return {
    groupId: selected,
    select: (id: number | null) =>
      startTransition(() => {
        setSelected(id);
        router.replace(boardHref(at, id), { scroll: false });
      }),
  };
}

/**
 * The Group select in the status row: "All students" plus every Group. While a Group is picked it
 * shows as an active chip whose ✕ clears it; the name still opens the select to switch Group.
 */
function GroupFilter({ groups, filter }: { groups: BoardGroup[]; filter: GroupFilterState }) {
  const { t, f } = useI18n();
  const sorted = useMemo(() => [...groups].sort((a, b) => f.compare(a.name, b.name)), [groups, f]);
  const current = groups.find((g) => g.id === filter.groupId);

  const select = (
    <select
      value={current ? String(current.id) : ""}
      onChange={(e) => filter.select(e.target.value ? Number(e.target.value) : null)}
      aria-label={t("board.groupFilter")}
      className="absolute inset-0 cursor-pointer appearance-none opacity-0"
    >
      <option value="">{t("board.allStudents")}</option>
      {sorted.map((g) => (
        <option key={g.id} value={String(g.id)}>
          <Dot color={g.color} />
          {g.name}
        </option>
      ))}
    </select>
  );

  if (!current)
    return (
      <span className="relative inline-flex items-center gap-1 rounded-full bg-surface py-0.5 ps-2.5 pe-2 font-bold text-ink shadow-[var(--shadow-card)] focus-within:outline-2 focus-within:outline-pine hover:shadow-[var(--shadow-lift)]">
        {t("board.groupAll", { label: t("board.groupFilter"), name: t("board.allStudents") })}
        <ChevronDown className="size-3.5 text-mute" aria-hidden />
        {select}
      </span>
    );

  return (
    <span className="inline-flex items-center rounded-full bg-pine text-on-pine font-bold">
      <span className="relative inline-flex items-center gap-1.5 rounded-s-full py-0.5 ps-2.5 pe-1 focus-within:outline-2 focus-within:outline-pine">
        <Dot color={current.color} />
        {current.name}
        {select}
      </span>
      <button
        type="button"
        onClick={() => filter.select(null)}
        className="inline-flex cursor-pointer items-center rounded-e-full py-0.5 ps-1 pe-2 hover:bg-pine-hover"
        aria-label={t("board.clearGroup", { name: current.name })}
        title={t("board.clearGroup", { name: current.name })}
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </span>
  );
}

/**
 * Keeps a live board current: refreshes every minute and whenever the page comes back into view
 * or back online. `stale` turns on when no refresh has landed for STALE_MS, measured on this
 * device's clock from when the current instant arrived, so server/phone clock skew can't trip it.
 */
function useLiveRefresh(isLive: boolean, instant: string) {
  const router = useRouter();
  const [retrying, startRetry] = useTransition();
  // The instant that went stale; a newer one arriving clears the warning by itself.
  const [staleInstant, setStaleInstant] = useState<string | null>(null);

  useEffect(() => {
    if (!isLive) return;
    const arrived = Date.now();
    const refresh = () => router.refresh();
    const onVisible = () => document.visibilityState === "visible" && refresh();
    const refreshId = setInterval(refresh, REFRESH_MS);
    const checkId = setInterval(() => Date.now() - arrived > STALE_MS && setStaleInstant(instant), 15_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(refreshId);
      clearInterval(checkId);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [isLive, instant, router]);

  return {
    stale: isLive && staleInstant === instant,
    retrying,
    retry: () => startRetry(() => router.refresh()),
  };
}

/** Clock, Now, date picker and time-of-day slider. */
function TimeControls({ travel, isLive, stale }: { travel: TimeTravel; isLive: boolean; stale: boolean }) {
  const { t, f } = useI18n();
  const { date, minutes, pending } = travel;

  return (
    <div className="flex min-w-0 flex-[1_1_36rem] flex-wrap items-center gap-x-4 gap-y-3">
      <div className="min-w-0">
        <p className={`${f.is12h ? "min-w-[6.5ch]" : "min-w-[4.5ch]"} text-[1.75rem] leading-none font-bold tracking-[-0.01em]`}>
          {f.clock(fromMinutes(minutes))}
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-[0.8125rem] font-semibold text-mute">
          {f.weekday(isoWeekday(date), "long")}, {f.isoDate(date)}
          {pending && <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-label={t("board.updating")} />}
        </p>
      </div>
      <button type="button" onClick={travel.goLive} className={isLive ? btn.primary : btn.secondary} aria-pressed={isLive}>
        {/* The pulse means "current"; a stale live board stops pulsing. */}
        <span
          className={`size-2 rounded-full ${isLive ? (stale ? "bg-live" : "bg-live motion-safe:animate-pulse") : "bg-faint"}`}
          aria-hidden
        />
        {t("board.now")}
      </button>
      <DateInput
        value={date}
        onValue={(iso) => iso && travel.pickDate(iso)}
        className={input}
        aria-label={t("board.date")}
      />
      <input
        type="range"
        min={0}
        max={24 * 60 - 15}
        step={15}
        value={minutes}
        onChange={(e) => travel.scrub(Number(e.target.value))}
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

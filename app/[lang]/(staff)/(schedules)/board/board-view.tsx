"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { CalendarPlus, Check, ChevronDown, ListFilter, LoaderCircle, X } from "lucide-react";
import { Badge, Dot, Notice, btn } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectGroupLabel, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@/components/ui/slider";
import { RadioGroup, RadioIndicator, RadioRow } from "@/components/ui/radio";
import { Toggle } from "@/components/ui/toggle";
import { DateField } from "@/components/date-time-inputs";
import { PageActions, PageFilters } from "@/components/page-actions";
import { ComingUpNext } from "@/modules/schedules/components/coming-up-next";
import { AddExceptionButton } from "@/modules/schedules/components/exception-dialog";
import { defaultExceptionTimes } from "@/modules/schedules/exception-times";
import { type HolidayMode, holidayModeText } from "@/modules/schedules/holiday-period";
import { kindSections } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { useShellSearch } from "@/components/app-shell";
import { arrangeRooms } from "@/modules/schedules/board-rooms";
import type { BoardGroup, BoardLocation, BoardStudent } from "@/modules/schedules/board-now";
import { BoardDaysProvider, BoardRooms, Reason, Tags } from "@/modules/schedules/components/board-rooms";
import type { BoardDays } from "@/modules/schedules/components/day-preview";
import { studentHref } from "@/lib/routes";
import { ChangingSoon } from "./changing-soon";
import { Tip } from "@/components/ui/tooltip";
import { ADD_EXCEPTION_HREF, LOCATIONS_HREF } from "@/modules/schedules/links";

type Props = {
  students: BoardStudent[];
  locations: BoardLocation[];
  /** Every Group and Club, for the Group filter's select. */
  groups: BoardGroup[];
  /** The Group filter (a Group or Club `public_id`) from the URL; null shows every student. */
  groupPublicId: string | null;
  instant: string;
  /** Facility-local "YYYY-MM-DDTHH:mm" of the shown instant. */
  localValue: string;
  isLive: boolean;
  /** Whether Holiday mode is in effect at the shown instant, and why. */
  holidayMode: HolidayMode;
  /** Every student's blocks on the shown day, streamed after the board for the card previews. */
  days: Promise<BoardDays>;
};

const REFRESH_MS = 60_000;
/** The slider's last position: 23:45. */
const LAST_SLOT = 24 * 60 - 15;
/** A live board that has not updated for this long says so: two missed refreshes and some slack. */
const STALE_MS = 150_000;

/** The board's URL for a shown time (null: live) and a Group filter (`public_id`, null: everyone). */
function boardHref(at: string | null, group: string | null) {
  const params = [at && `at=${at}`, group !== null && `group=${group}`].filter(Boolean);
  return params.length ? `/board?${params.join("&")}` : "/board";
}

export function BoardView(props: Props) {
  const { students, locations, groups, instant, isLive, holidayMode, days } = props;
  const { t, f } = useI18n();
  const router = useRouter();
  // The search lives in the shell's palette; the board filters by it and owns what Enter does.
  const { query, setQuery, registerSubmit } = useShellSearch();

  const url = useBoardUrl(props.localValue, isLive, props.groupPublicId);
  const selectedGroupId = useMemo(
    () => (url.groupPublicId === null ? null : (groups.find((g) => g.publicId === url.groupPublicId)?.id ?? null)),
    [groups, url.groupPublicId],
  );

  const board = useMemo(
    () => arrangeRooms({ locations, students, query, groupId: selectedGroupId, compare: f.compare }),
    [students, locations, query, selectedGroupId, f],
  );

  const single = board.searching && board.visible.length === 1 ? board.visible[0] : undefined;
  useEffect(
    () =>
      registerSubmit(() => {
        if (single) router.push(studentHref(single.publicId));
      }),
    [registerSubmit, single, router],
  );
  const live = useLiveRefresh(isLive, instant);

  return (
    <BoardDaysProvider days={days} instant={instant}>
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <TimeControls
          travel={url}
          isLive={isLive}
          stale={live.stale}
        />
      </div>

      {query.trim() && (
        <div className="flex items-center gap-2 text-sm text-mute">
          <Badge tone="neutral">{t("board.searching", { query: query.trim() })}</Badge>
          <Button onClick={() => setQuery("")} className={btn.ghost}>
            <X aria-hidden />
            {t("nav.clearSearch")}
          </Button>
        </div>
      )}

      {live.stale && (
        <TimeNotice action={t("board.retry")} onAction={live.retry} pending={live.retrying}>
          {t("board.stale", { time: f.time(instant) })}
        </TimeNotice>
      )}

      {!isLive && (
        <TimeNotice action={t("board.backToNow")} onAction={url.goLive}>
          {t("board.notLive")}
        </TimeNotice>
      )}

      {/* Below md the row holds only the Holiday mode badge: without one it takes no space. */}
      <div className={`${holidayMode ? "flex" : "hidden md:flex"} flex-wrap items-center gap-2 text-sm text-mute`}>
        {holidayMode && <Badge tone="amber">{holidayModeText({ t, f }, holidayMode, "board")}</Badge>}
        {/* On a phone the filter is the "Group or Club" page action. */}
        <span className="hidden md:contents">
          <GroupFilter groups={groups} url={url} />
        </span>
      </div>
      <PageFilters label={t("board.groupFilter")} icon={<ListFilter />} order={1} phone={<GroupPicker groups={groups} url={url} />} />
      <PageActions actions={[{ key: "exception", label: t("students.exceptions.add"), icon: <CalendarPlus />, order: 0, href: ADD_EXCEPTION_HREF }]} />

      {/* While a new time loads, the rooms still show the old one: dim them until it arrives. */}
      <div
        className={`flex flex-col gap-4 transition-opacity duration-200 ${url.busy ? "opacity-50" : ""}`}
        aria-busy={url.busy}
      >
        <ChangingSoon students={board.visible} locations={locations} instant={instant} />

        {board.unplaced && (
          <Notice>
            {t.rich("board.noFacility", {
              count: board.unplaced.length,
              link: (chunks) => (
                <Link href={LOCATIONS_HREF} className="underline">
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
            locations={locations}
            instant={instant}
          />
        )}

        {board.searching && board.visible.length === 0 && (
          <p className="rounded-[var(--radius-room)] bg-surface px-4 py-6 text-center text-sm text-mute shadow-[var(--shadow-card)]">
            {t("board.noMatch", { query: query.trim() })}
          </p>
        )}

        <BoardRooms board={board} groups={groups} instant={instant} />
      </div>
    </div>
    </BoardDaysProvider>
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
        <Button variant="secondary" onClick={onAction}>
          {pending && <LoaderCircle className="motion-safe:animate-spin" aria-hidden />}
          {action}
        </Button>
      </span>
    </Notice>
  );
}

/**
 * A search that narrows to one student answers in full: where, why, until, and what's next. It
 * also offers "Add one-off entry": the exception form in a dialog, starting at the shown instant.
 * Saving refreshes the board, which then shows the student by the new Exception.
 */
function Answer({
  s,
  location,
  locations,
  instant,
}: {
  s: BoardStudent;
  location: BoardLocation | undefined;
  locations: readonly BoardLocation[];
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
        <Link href={studentHref(s.publicId)} className="text-xl font-bold hover:underline">
          {s.name}
        </Link>
        <Tags s={s} />
      </div>
      <p className="room-ink text-[1.625rem] leading-tight font-bold">{location?.name ?? "—"}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-mute">
        <span className="flex min-w-0 items-center gap-1.5">
          <Reason s={s} />
        </span>
        {s.now.endsAt && (
          <span className="font-bold text-ink">{t("board.untilTime", { time: f.time(s.now.endsAt) })}</span>
        )}
      </div>
      <div className="text-sm">
        <ComingUpNext next={s.next} from={instant} />
      </div>
      <div>
        <AddExceptionButton
          target={{ kind: "student", studentId: s.id, name: s.name }}
          locations={locations}
          // Fixed when it opens: a live refresh moves the instant meanwhile.
          initial={() => defaultExceptionTimes(instant)}
        />
      </div>
    </section>
  );
}

type BoardUrl = ReturnType<typeof useBoardUrl>;

/**
 * The board's URL: the shown time (`at`, absent when live) and the Group filter (`group`). Every
 * change (slider, date, "Now", Group) goes through here and builds the URL from the latest values
 * asked for, so one change never drops another that hasn't landed yet: a slider move still in its
 * debounce, or a Group picked a moment ago.
 *
 * Also the shown date and slider position, and whether the rooms are behind the clock (the slider
 * moved, or the new instant is still loading). A Group narrows the board at once; its URL follows
 * in the background without dimming the rooms.
 */
function useBoardUrl(localValue: string, isLive: boolean, groupPublicId: string | null) {
  const router = useRouter();
  const [timePending, startTime] = useTransition();
  const [groupPending, startGroup] = useTransition();
  const [date, time] = localValue.split("T");
  const [minutes, setMinutes] = useState(toMinutes(time));
  const [group, setGroup] = useOptimistic(groupPublicId);
  const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);
  // What the URL should say: the last values asked for, which may not have landed yet.
  const wanted = useRef({ at: isLive ? null : localValue, group: groupPublicId });

  // Keep the slider in sync when the server-rendered instant changes (e.g. live refresh).
  const [prevLocal, setPrevLocal] = useState(localValue);
  if (prevLocal !== localValue) {
    setPrevLocal(localValue);
    setMinutes(toMinutes(time));
  }

  // Once nothing of ours is in flight, follow the URL the page shows, so navigation from
  // elsewhere (the guide's board link, back and forward) is not undone by the next change here.
  const shownAt = isLive ? null : localValue;
  useEffect(() => {
    if (timePending || groupPending || debounce.current) return;
    wanted.current = { at: shownAt, group: groupPublicId };
  }, [shownAt, groupPublicId, timePending, groupPending]);

  const cancelScrub = () => {
    clearTimeout(debounce.current);
    debounce.current = undefined;
  };
  /** Records the change and returns the URL with it and everything else asked for. */
  const hrefWith = (change: Partial<typeof wanted.current>) => {
    wanted.current = { ...wanted.current, ...change };
    return boardHref(wanted.current.at, wanted.current.group);
  };
  const goTo = (at: string | null) => {
    cancelScrub();
    const href = hrefWith({ at });
    startTime(() => router.replace(href, { scroll: false }));
  };
  // The date asked for last: a picked date may not have landed when the slider moves.
  const wantedDate = () => (wanted.current.at ?? localValue).split("T")[0];

  return {
    date,
    minutes,
    pending: timePending,
    busy: timePending || minutes !== toMinutes(time),
    groupPublicId: group,
    scrub: (m: number) => {
      setMinutes(m);
      const at = `${wantedDate()}T${fromMinutes(m)}`;
      // Recorded now, so a Group picked during the debounce keeps this position.
      wanted.current = { ...wanted.current, at };
      clearTimeout(debounce.current);
      debounce.current = setTimeout(() => goTo(at), 250);
    },
    pickDate: (iso: string) => iso !== wantedDate() && goTo(`${iso}T${fromMinutes(minutes)}`),
    goLive: () => goTo(null),
    selectGroup: (publicId: string | null) => {
      // The URL carries any waiting slider position along, so the debounce has nothing left to send.
      cancelScrub();
      const href = hrefWith({ group: publicId });
      startGroup(() => {
        setGroup(publicId);
        router.replace(href, { scroll: false });
      });
    },
  };
}

/**
 * The Group select in the status row: "All students", then every Group and every Club in two
 * labelled sections; one Group or Club at a time. While one is picked it shows as an active chip
 * whose ✕ clears it; the name still opens the select to switch.
 */
function GroupFilter({ groups, url }: { groups: BoardGroup[]; url: BoardUrl }) {
  const { t } = useI18n();
  const current = groups.find((g) => g.publicId === url.groupPublicId);

  // One trigger in both states, so it keeps the focus when a Group is picked or cleared from it.
  return (
    <span className={`inline-flex items-center rounded-full font-bold ${current ? "bg-pine-soft text-pine" : ""}`}>
      <GroupSelect
        groups={groups}
        url={url}
        current={current}
        className={`inline-flex cursor-pointer items-center py-0.5 ps-2.5 ${
          current
            ? "gap-1.5 rounded-s-full pe-1 hover:bg-pine-soft-hover"
            : "gap-1 rounded-full bg-surface pe-2 text-ink shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-lift)]"
        }`}
      >
        {current ? (
          <>
            <Dot color={current.color} />
            {current.name}
          </>
        ) : (
          <>
            {t("board.allStudents")}
            <ChevronDown className="size-3.5 text-mute" aria-hidden />
          </>
        )}
      </GroupSelect>
      {current && (
        <Tip label={t("board.clearGroup", { name: current.name })}>
          <Button
            onClick={() => url.selectGroup(null)}
            className="inline-flex cursor-pointer items-center rounded-e-full py-0.5 ps-1 pe-2 hover:bg-pine-soft-hover"
            aria-label={t("board.clearGroup", { name: current.name })}
          >
            <X className="size-3.5" aria-hidden />
          </Button>
        </Tip>
      )}
    </span>
  );
}

/** The radio value for "All students": no Group has this public id. */
const ALL_GROUPS = "all";

/**
 * The Group filter on a phone, in the dialog of the "Group or Club" page action: "All students",
 * then every Group and every Club, each a row with a check on the one that is picked. Picking
 * applies it straight away.
 */
function GroupPicker({ groups, url }: { groups: BoardGroup[]; url: BoardUrl }) {
  const { t, f } = useI18n();
  const sections = useMemo(
    () => kindSections(groups.toSorted((a, b) => f.compare(a.name, b.name))).filter((s) => s.items.length > 0),
    [groups, f],
  );
  const row = (value: string, name: string, color?: string | null) => (
    <RadioRow
      key={value}
      value={value}
      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-start text-sm font-semibold hover:bg-sunken data-checked:bg-pine-soft data-checked:text-pine"
    >
      {color !== undefined && <Dot color={color} />}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <RadioIndicator aria-hidden>
        <Check className="size-4 shrink-0" />
      </RadioIndicator>
    </RadioRow>
  );
  return (
    <RadioGroup
      aria-label={t("board.groupFilter")}
      value={url.groupPublicId ?? ALL_GROUPS}
      onValueChange={(next) => url.selectGroup(next === ALL_GROUPS ? null : next)}
      className="-mx-3 flex max-h-[60dvh] flex-col gap-2 overflow-y-auto"
    >
      <div>{row(ALL_GROUPS, t("board.allStudents"))}</div>
      {sections.map((s) => (
        <section key={s.kind} aria-label={t(s.label)}>
          <h3 className="px-3 pt-1 pb-1 text-xs font-bold text-mute">{t(s.label)}</h3>
          {s.items.map((g) => row(g.publicId, g.name, g.color))}
        </section>
      ))}
    </RadioGroup>
  );
}

/**
 * The Group filter's select; `children` are what its trigger shows (the chip), which
 * also says what is picked, so the trigger is named "Group or Club". The options are plain names.
 */
function GroupSelect({
  groups,
  url,
  current,
  className,
  children,
}: {
  groups: BoardGroup[];
  url: BoardUrl;
  current: BoardGroup | undefined;
  className: string;
  children: React.ReactNode;
}) {
  const { t, f } = useI18n();
  const sections = useMemo(() => {
    const sorted = groups.toSorted((a, b) => f.compare(a.name, b.name));
    return kindSections(sorted).filter((s) => s.items.length > 0);
  }, [groups, f]);
  return (
    <Select value={current ? current.publicId : ""} onValueChange={(next) => url.selectGroup(next || null)}>
      <SelectTrigger unstyled aria-label={t("board.groupFilter")} className={className}>
        {children}
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="">{t("board.allStudents")}</SelectItem>
        {sections.map((s) => (
          <SelectGroup key={s.kind}>
            <SelectGroupLabel>{t(s.label)}</SelectGroupLabel>
            {s.items.map((g) => (
              <SelectItem key={g.publicId} value={g.publicId}>
                {g.name}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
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

/** Clock, Now, date picker (and what follows it) and time-of-day slider. */
function TimeControls({
  travel,
  isLive,
  stale,
}: {
  travel: BoardUrl;
  isLive: boolean;
  stale: boolean;
}) {
  const { t, f } = useI18n();
  const { date, minutes, pending } = travel;

  return (
    <div className="flex min-w-0 flex-[1_1_36rem] flex-wrap items-center gap-x-4 gap-y-3">
      <div className="min-w-0">
        <p className={`${f.is12h ? "min-w-[6.5ch]" : "min-w-[4.5ch]"} text-[1.75rem] leading-none font-bold tracking-[-0.01em]`}>
          {f.clock(fromMinutes(minutes))}
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-[0.8125rem] font-semibold text-mute">
          {/* The date itself is in the date field beside it. */}
          {f.weekday(isoWeekday(date), "long")}
          {pending && <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-label={t("board.updating")} />}
        </p>
      </div>
      {/* Pressed while live; pressing it again changes nothing. */}
      <Toggle pressed={isLive} onPressedChange={() => travel.goLive()} className={isLive ? btn.primary : btn.secondary}>
        {/* The pulse means "current"; a stale live board stops pulsing. */}
        <span
          className={`size-2 rounded-full ${isLive ? (stale ? "bg-live" : "bg-live motion-safe:animate-pulse") : "bg-faint"}`}
          aria-hidden
        />
        {t("board.now")}
      </Toggle>
      <DateField value={date} onValueChange={(iso) => iso && travel.pickDate(iso)} aria-label={t("board.date")} />
      <Slider
        value={minutes}
        onValueChange={(value) => {
          if (typeof value === "number") travel.scrub(value);
        }}
        min={0}
        max={LAST_SLOT}
        step={15}
        largeStep={60}
        format={(value) => f.clock(fromMinutes(value))}
        className="min-w-40 flex-1"
      >
        <SliderControl>
          <SliderTrack>
            <SliderIndicator />
            <SliderThumb aria-label={t("board.timeOfDay")} />
          </SliderTrack>
        </SliderControl>
      </Slider>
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

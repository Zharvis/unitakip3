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
import { NameCard } from "@/components/name-card";
import { PageActions, PageFilters } from "@/components/page-actions";
import { ComingUpNext } from "@/modules/schedules/components/coming-up-next";
import { AddExceptionButton } from "@/modules/schedules/components/exception-dialog";
import { defaultExceptionTimes } from "@/modules/schedules/exception-times";
import type { Block } from "@/modules/schedules/block";
import type { TimedBlock } from "@/modules/schedules/board";
import { type HolidayMode, holidayModeText } from "@/modules/schedules/holiday-period";
import { kindSections, type GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { useShellSearch } from "@/components/app-shell";
import { arrangeRooms, type LocationRole, type Room } from "@/modules/schedules/board-rooms";
import { groupSections } from "@/lib/group-sections";
import { studentHref } from "@/lib/routes";
import { DayPreview, DayPreviewProvider, type BoardDays } from "./day-preview";
import { ChangingSoon } from "./changing-soon";
import { Tip } from "@/components/ui/tooltip";
import { ADD_EXCEPTION_HREF, LOCATIONS_HREF } from "@/modules/schedules/links";

export type BoardStudent = {
  id: number;
  publicId: string;
  name: string;
  outsidePaused: boolean;
  /** Where they are now (`now.locationId`), which room lists them; null for none. */
  locationId: number | null;
  /** The Groups and Clubs the student is currently a member of, for the Group filter. */
  groupIds: readonly number[];
  /** The student's Group (Clubs don't count), which their room lists them under; null for none. */
  groupId: number | null;
  /** In the default block: nothing else places them. */
  byDefault: boolean;
  /** Their Uni plan is empty and not paused (`uniPlan.missing`). */
  uniPlanMissing: boolean;
  /** Where they are now (`board.now`). */
  now: TimedBlock;
  /** Where they go next (`board.next`); null when nothing changes before the end of tomorrow. */
  next: (TimedBlock & { startsAt: string }) | null;
};

type BoardLocation = {
  id: number;
  name: string;
  color: string | null;
  role: LocationRole;
};

type BoardGroup = { id: number; publicId: string; name: string; color: string | null; kind: GroupKind };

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

type BoardRoom = Room<BoardLocation, BoardStudent>;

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
  const preview = useMemo(() => ({ days, instant }), [days, instant]);
  // The Groups a room splits its students by; Clubs don't.
  const roomGroups = useMemo(() => groups.filter((g) => g.kind === "group"), [groups]);

  return (
    <DayPreviewProvider value={preview}>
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
                    <RoomView room={r} groups={roomGroups} instant={instant} />
                  </div>
                ))}
                {board.empty.length > 0 && (
                  <EmptyRooms rooms={board.empty} className="order-3 lg:order-none" />
                )}
              </div>
            )}
            <div className="order-2 lg:order-none lg:col-start-1 lg:row-start-1">
              <RoomView room={board.main} groups={roomGroups} instant={instant} />
            </div>
          </div>
        )}

        {/* A Group with nobody in any room: no room takes the main column, all of them stay quiet. */}
        {!board.main && board.empty.length > 0 && (
          <EmptyRooms rooms={board.empty} />
        )}

        {board.noUniPlan.length > 0 && (
          <NoUniPlan students={board.noUniPlan} groups={roomGroups} instant={instant} />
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
        <Button variant="secondary" onClick={onAction}>
          {pending && <LoaderCircle className="motion-safe:animate-spin" aria-hidden />}
          {action}
        </Button>
      </span>
    </Notice>
  );
}

/** Rooms with nobody in them: as many columns as fit at a width that keeps the room name whole. */
function EmptyRooms({ rooms, className = "" }: { rooms: BoardRoom[]; className?: string }) {
  return (
    <div className={`grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-2 ${className}`}>
      {rooms.map((r) => (
        <QuietRoom key={r.location.id} location={r.location} />
      ))}
    </div>
  );
}

/** A room with nobody in it: one quiet line, its name and a faint zero. */
function QuietRoom({ location }: { location: BoardLocation }) {
  const { f } = useI18n();
  return (
    <section
      className="room room-quiet flex items-center gap-2 px-3.5 py-2.5"
      style={{ "--c": location.color ?? undefined } as React.CSSProperties}
      aria-label={location.name}
    >
      <Dot color={location.color} />
      <h2 className="truncate text-sm font-bold">{location.name}</h2>
      <span className="ms-auto text-base leading-none font-bold text-faint">{f.number(0)}</span>
    </section>
  );
}

/**
 * An occupied room: its students under a heading per Group present in it (Groups A–Z, then "No
 * group"). A Group with nobody in the room gets no heading, and a room where nobody has a Group gets
 * none at all.
 */
function RoomView({
  room,
  groups,
  instant,
}: {
  room: BoardRoom;
  groups: readonly BoardGroup[];
  instant: string;
}) {
  const { t, f } = useI18n();
  const { location, students } = room;
  if (students.length === 0) return <QuietRoom location={location} />;
  const sections = groupSections(students, groups, f.compare);
  const headed = sections.some((s) => s.group);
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
      <div className="flex flex-col gap-3">
        {sections.map(({ group, students }) => {
          const name = group?.name ?? t("students.groups.noGroup");
          return (
            <section key={group?.id ?? "none"} aria-label={headed ? name : undefined}>
              {headed && (
                <h3 className="flex items-center gap-1.5 px-1 pb-1.5 text-xs font-bold text-mute">
                  {group && <Dot color={group.color} />}
                  <span className="truncate">{name}</span>
                  <span className="text-faint">{f.number(students.length)}</span>
                </h3>
              )}
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.25rem,1fr))] gap-2">
                {students.map((s) => (
                  <li key={s.id} className="grid">
                    <StudentCard s={s} instant={instant} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Students in the Facility by default with no Uni plan on file: listed apart from every room, as
 * the board can't tell whether they are at Uni.
 */
function NoUniPlan({
  students,
  groups,
  instant,
}: {
  students: BoardStudent[];
  groups: readonly BoardGroup[];
  instant: string;
}) {
  const { t, f } = useI18n();
  const sections = groupSections(students, groups, f.compare);
  const headed = sections.some((s) => s.group);
  return (
    <section className="room room-quiet p-3.5" aria-label={t("board.noUniPlan")}>
      <header className="flex items-baseline gap-2 px-1 pb-1">
        <h2 className="truncate text-base font-bold">{t("board.noUniPlan")}</h2>
        <span className="ms-auto text-[1.625rem] leading-none font-bold text-mute">{f.number(students.length)}</span>
      </header>
      <p className="px-1 pb-3 text-xs text-mute">{t("board.noUniPlanNote")}</p>
      <div className="flex flex-col gap-3">
        {sections.map(({ group, students: sectionStudents }) => {
          const name = group?.name ?? t("students.groups.noGroup");
          return (
            <section key={group?.id ?? "none"} aria-label={headed ? name : undefined}>
              {headed && (
                <h3 className="flex items-center gap-1.5 px-1 pb-1.5 text-xs font-bold text-mute">
                  {group && <Dot color={group.color} />}
                  <span className="truncate">{name}</span>
                  <span className="text-faint">{f.number(sectionStudents.length)}</span>
                </h3>
              )}
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.25rem,1fr))] gap-2">
                {sectionStudents.map((s) => (
                  <li key={s.id} className="grid">
                    <StudentCard s={s} instant={instant} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Why the student is where they are: the block's label and detail. The card already sits in the
 * block's location, so the place is left out: the default block shows nothing, and a Uni plan block
 * (labelled by its location) shows only its course.
 */
function Reason({ s }: { s: BoardStudent }) {
  const { block } = s.now;
  if (block.source === "default") return null;
  const text = block.source === "uni_plan" ? block.detail : labelWithDetail(block);
  if (!text) return null;
  return (
    <>
      {(block.source === "group" || block.source === "club") && <Dot color={block.color} />}
      <span className="truncate">{text}</span>
    </>
  );
}

/** "Football · Training": a one-line label. */
function labelWithDetail(block: Block) {
  return block.detail ? `${block.label} · ${block.detail}` : block.label;
}

/**
 * What comes next. When it starts as the current block ends, the card's "until" time already says
 * when, so the line names only what.
 */
function NextLine({ next, endsAt, instant }: { next: BoardStudent["next"]; endsAt: string | null; instant: string }) {
  const { t, f } = useI18n();
  if (!next) return null;
  const tomorrow = f.date(next.startsAt) !== f.date(instant);
  const what = labelWithDetail(next.block);
  const timeShown = !tomorrow && endsAt !== null && Date.parse(endsAt) === Date.parse(next.startsAt);
  return (
    <>
      <span className="sr-only">{t("next.title")}:</span>
      <Dot color={next.block.color} />
      <span className="truncate">
        {timeShown
          ? what
          : t(tomorrow ? "next.shortTomorrow" : "next.short", { time: f.time(next.startsAt), what })}
      </span>
    </>
  );
}

function Tags({ s }: { s: BoardStudent }) {
  const { t } = useI18n();
  return (
    <>
      {s.now.block.oneOff && <Badge tone="red">{t("board.oneOff")}</Badge>}
      {s.now.block.club && <Badge>{t("board.club")}</Badge>}
      {s.outsidePaused && <Badge tone="amber">{t("common.paused")}</Badge>}
    </>
  );
}

function StudentCard({ s, instant }: { s: BoardStudent; instant: string }) {
  const { t, f } = useI18n();
  return (
    <DayPreview studentId={s.id} studentPublicId={s.publicId} name={s.name}>
      {(describedBy, action) => (
        <NameCard
          name={s.name}
          href={studentHref(s.publicId)}
          describedBy={describedBy}
          action={action}
          tags={<Tags s={s} />}
          detail={<Reason s={s} />}
          time={s.now.endsAt ? t("board.untilTime", { time: f.time(s.now.endsAt) }) : undefined}
          footer={<NextLine next={s.next} endsAt={s.now.endsAt} instant={instant} />}
        />
      )}
    </DayPreview>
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

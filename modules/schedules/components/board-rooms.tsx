"use client";

// The board's rooms: the fullest room in the big column, the other occupied rooms beside it, empty
// rooms as quiet lines, and the students with no Uni plan apart. Shared by the Live board (which
// adds the time controls, the Group filter and the search above) and staff Home's board-now part
// (the rooms alone, live).
import { useMemo } from "react";
import { Badge, Dot } from "@/components/ui";
import { NameCard } from "@/components/name-card";
import { groupSections } from "@/lib/group-sections";
import { useI18n } from "@/lib/i18n/client";
import { studentHref } from "@/lib/routes";
import type { Block } from "@/modules/schedules/block";
import type { BoardGroup, BoardLocation, BoardStudent } from "@/modules/schedules/board-now";
import { arrangeRooms, type Room, type RoomArrangement } from "@/modules/schedules/board-rooms";
import { untilWhen } from "@/modules/schedules/day-time";
import { DayPreview, DayPreviewProvider, type BoardDays } from "./day-preview";

type BoardRoom = Room<BoardLocation, BoardStudent>;

/**
 * Provides the shown day to every student card's day preview below it: `days` streams in after
 * the board, for the instant the board shows.
 */
export function BoardDaysProvider({ days, instant, children }: { days: Promise<BoardDays>; instant: string; children: React.ReactNode }) {
  const value = useMemo(() => ({ days, instant }), [days, instant]);
  return <DayPreviewProvider value={value}>{children}</DayPreviewProvider>;
}

/**
 * Every room with everyone in it, as the Live board shows them with no Group filter or search:
 * for staff Home's board-now part.
 */
export function AllBoardRooms({
  students,
  locations,
  groups,
  instant,
  days,
}: {
  students: BoardStudent[];
  locations: BoardLocation[];
  groups: readonly BoardGroup[];
  instant: string;
  days: Promise<BoardDays>;
}) {
  const { f } = useI18n();
  const board = useMemo(() => arrangeRooms({ locations, students, query: "", compare: f.compare }), [locations, students, f]);
  return (
    <BoardDaysProvider days={days} instant={instant}>
      <div className="flex flex-col gap-4">
        <BoardRooms board={board} groups={groups} instant={instant} />
      </div>
    </BoardDaysProvider>
  );
}

/**
 * The arranged rooms. Below lg: occupied rooms, then the fullest room, then the empty rooms as one line of names. From lg: the
 * fullest room on the left; on the right, occupied rooms full-width by headcount, then empty rooms
 * as a quiet group. Needs a `BoardDaysProvider` above it.
 */
export function BoardRooms({
  board,
  groups,
  instant,
}: {
  board: RoomArrangement<BoardLocation, BoardStudent>;
  /** Every Group and Club; a room splits its students by the Groups among them (not Clubs). */
  groups: readonly BoardGroup[];
  instant: string;
}) {
  const roomGroups = useMemo(() => groups.filter((g) => g.kind === "group"), [groups]);
  return (
    <>
      {board.main && (
        <div className={`grid items-start gap-4 ${board.side.length || board.empty.length ? "lg:grid-cols-[1.55fr_1fr]" : ""}`}>
          {(board.side.length > 0 || board.empty.length > 0) && (
            <div className="contents lg:col-start-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-4">
              {board.side.map((r) => (
                <div key={r.location.id} className="order-1 lg:order-none">
                  <RoomView room={r} groups={roomGroups} instant={instant} />
                </div>
              ))}
              {board.empty.length > 0 && <EmptyRooms rooms={board.empty} className="order-3 lg:order-none" />}
            </div>
          )}
          <div className="order-2 lg:order-none lg:col-start-1 lg:row-start-1">
            <RoomView room={board.main} groups={roomGroups} instant={instant} />
          </div>
        </div>
      )}

      {/* A Group with nobody in any room: no room takes the main column, all of them stay quiet. */}
      {!board.main && board.empty.length > 0 && <EmptyRooms rooms={board.empty} />}

      {board.noUniPlan.length > 0 && <NoUniPlan students={board.noUniPlan} groups={roomGroups} instant={instant} />}
    </>
  );
}

/**
 * Rooms with nobody in them, under one "Empty" label. Below lg one wrapping line of dots and names,
 * so a phone doesn't scroll past a stack of zeros; from lg quiet rooms, as many columns as fit at a
 * width that keeps the room name whole.
 */
function EmptyRooms({ rooms, className = "" }: { rooms: BoardRoom[]; className?: string }) {
  const { t } = useI18n();
  return (
    <section
      aria-label={t("board.emptyRooms")}
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-sm lg:grid lg:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] lg:gap-2 lg:px-0 ${className}`}
    >
      <span aria-hidden className="font-bold text-mute lg:hidden">
        {t("board.emptyRooms")}
      </span>
      {rooms.map((r) => (
        <QuietRoom key={r.location.id} location={r.location} compact />
      ))}
    </section>
  );
}

/**
 * A room with nobody in it: one quiet line, its name and a faint zero. `compact` (among the empty
 * rooms) drops the room and the zero below lg, leaving its dot and name.
 */
function QuietRoom({ location, compact = false }: { location: BoardLocation; compact?: boolean }) {
  const { f } = useI18n();
  return (
    <section
      className={`room room-quiet flex min-w-0 items-center gap-2 px-3.5 py-2.5 ${compact ? "max-lg:gap-1.5 max-lg:bg-transparent max-lg:p-0" : ""}`}
      style={{ "--c": location.color ?? undefined } as React.CSSProperties}
      aria-label={location.name}
    >
      <Dot color={location.color} />
      <h2 className={`truncate text-sm font-bold ${compact ? "max-lg:font-semibold" : ""}`}>{location.name}</h2>
      <span className={`ms-auto text-base leading-none font-bold text-faint ${compact ? "max-lg:hidden" : ""}`}>{f.number(0)}</span>
    </section>
  );
}

/**
 * An occupied room: its students under a heading per Group present in it (Groups A–Z, then "No
 * group"). A Group with nobody in the room gets no heading, and a room where nobody has a Group gets
 * none at all.
 */
function RoomView({ room, groups, instant }: { room: BoardRoom; groups: readonly BoardGroup[]; instant: string }) {
  const { f } = useI18n();
  const { location, students } = room;
  if (students.length === 0) return <QuietRoom location={location} />;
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
      <GroupedCards students={students} groups={groups} instant={instant} />
    </section>
  );
}

/**
 * Students in the Facility by default with no Uni plan on file: listed apart from every room, as
 * the board can't tell whether they are at Uni.
 */
function NoUniPlan({ students, groups, instant }: { students: BoardStudent[]; groups: readonly BoardGroup[]; instant: string }) {
  const { t, f } = useI18n();
  return (
    <section className="room room-quiet p-3.5" aria-label={t("board.noUniPlan")}>
      <header className="flex items-baseline gap-2 px-1 pb-1">
        <h2 className="truncate text-base font-bold">{t("board.noUniPlan")}</h2>
        <span className="ms-auto text-[1.625rem] leading-none font-bold text-mute">{f.number(students.length)}</span>
      </header>
      <p className="px-1 pb-3 text-xs text-mute">{t("board.noUniPlanNote")}</p>
      <GroupedCards students={students} groups={groups} instant={instant} />
    </section>
  );
}

/** Student cards under a heading per Group among them; no headings when none of them has a Group. */
function GroupedCards({ students, groups, instant }: { students: BoardStudent[]; groups: readonly BoardGroup[]; instant: string }) {
  const { t, f } = useI18n();
  const sections = groupSections(students, groups, f.compare);
  const headed = sections.some((s) => s.group);
  return (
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
  );
}

/**
 * Why the student is where they are: the block's label and detail. The card already sits in the
 * block's location, so the place is left out: the default block shows nothing, and a Uni plan block
 * (labelled by its location) shows only its course.
 */
export function Reason({ s }: { s: BoardStudent }) {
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
        {timeShown ? what : t(tomorrow ? "next.shortTomorrow" : "next.short", { time: f.time(next.startsAt), what })}
      </span>
    </>
  );
}

export function Tags({ s }: { s: BoardStudent }) {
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
          time={s.now.endsAt ? untilWhen({ t, f }, s.now.endsAt, instant) : undefined}
          footer={<NextLine next={s.next} endsAt={s.now.endsAt} instant={instant} />}
        />
      )}
    </DayPreview>
  );
}

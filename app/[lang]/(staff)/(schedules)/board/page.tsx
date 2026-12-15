import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import * as board from "@/modules/schedules/board";
import { getGroups, groupOf } from "@/lib/groups";
import { activeWithMemberships } from "@/lib/students";
import { getLocations } from "@/modules/schedules/data";
import { groupFilter } from "@/lib/group-kind";
import * as holiday from "@/modules/schedules/holiday";
import * as uniPlan from "@/modules/schedules/uni-plan";
import { dateToLocal, localToDate } from "@/lib/time";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { BoardView, type BoardStudent } from "./board-view";
import type { BoardDays } from "./day-preview";
import { BoardSkeleton } from "@/components/skeleton";
import { BoardSummaryCards } from "@/modules/schedules/components/board-summary-cards";

export const generateMetadata = pageTitle("nav.board");

export default async function BoardPage({ searchParams }: PageProps<"/[lang]/board">) {
  const { t } = await getI18n();
  return (
    <>
      <Suspense fallback={<BoardSkeleton label={t("board.loading")} />}>
        <Board searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <BoardSummaryCards />
      </Suspense>
    </>
  );
}

async function Board({ searchParams }: { searchParams: PageProps<"/[lang]/board">["searchParams"] }) {
  const [{ supabase }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const { at, group } = await searchParams;

  const isLive = typeof at !== "string" || at === "";
  let instant = new Date();
  if (!isLive) {
    try {
      instant = localToDate(at);
    } catch {
      // Invalid ?at= value: fall back to now.
    }
  }

  // The shown day for every student, for the card previews. Not awaited: it streams in after
  // the board, and a failure only means the previews say so.
  const days: Promise<BoardDays> = board
    .day(supabase, t, instant)
    .then((byStudent) => Object.fromEntries(byStudent))
    .catch(() => null);

  const [nowById, nextById, students, locations, groups, uniPlanMissing, holidayMode] = await Promise.all([
    board.now(supabase, t, instant),
    board.next(supabase, t, instant),
    // Membership (Groups and Clubs) is current, not dated: the Group filter uses today's members at
    // any shown instant.
    activeWithMemberships(supabase),
    getLocations(supabase),
    getGroups(supabase),
    // Whether a Uni plan is on file is current, like membership; whether Holiday mode pauses
    // every plan is read at the shown instant.
    uniPlan.missing(supabase, instant),
    holiday.at(supabase, instant),
  ]);

  const groupPublicId = groupFilter(group, groups)?.publicId ?? null;

  const studentById = new Map(students.map((s) => [s.id, s]));

  const rows: BoardStudent[] = [...nowById.values()].flatMap((now) => {
    const s = studentById.get(now.studentId);
    if (!s) return [];
    return [
      {
        id: s.id,
        publicId: s.publicId,
        name: t("common.fullName", { first: s.firstName, last: s.lastName }),
        outsidePaused: s.outsidePaused,
        groupIds: s.memberships.map((m) => m.group_id),
        // Clubs don't split a room.
        groupId: groupOf(s.memberships),
        locationId: now.locationId,
        byDefault: now.block.source === "default",
        uniPlanMissing: uniPlanMissing.has(s.id),
        now,
        next: nextById.get(s.id) ?? null,
      },
    ];
  });

  return (
    <BoardView
      students={rows}
      locations={locations.map((l) => ({
        id: l.id,
        name: l.name,
        color: l.color,
        role: l.role,
      }))}
      groups={groups}
      groupPublicId={groupPublicId}
      instant={instant.toISOString()}
      localValue={dateToLocal(instant)}
      isLive={isLive}
      holidayMode={holidayMode}
      days={days}
    />
  );
}

import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import * as board from "@/modules/schedules/board";
import { getGroups } from "@/lib/data";
import { getLocations, getSettings } from "@/modules/schedules/data";
import { groupFilter } from "@/lib/group-kind";
import { groupOf } from "@/lib/membership";
import * as holiday from "@/modules/schedules/holiday";
import * as uniPlan from "@/modules/schedules/uni-plan";
import { dateToLocal, localToDate } from "@/lib/time";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { BoardView, type BoardStudent } from "./board-view";
import type { BoardDays } from "./day-preview";
import { BoardSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("nav.board");

export default async function BoardPage({ searchParams }: PageProps<"/[lang]/board">) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<BoardSkeleton label={t("board.loading")} />}>
      <Board searchParams={searchParams} />
    </Suspense>
  );
}

async function Board({ searchParams }: { searchParams: PageProps<"/[lang]/board">["searchParams"] }) {
  const [{ supabase }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const { at, group } = await searchParams;
  const settings = await getSettings(supabase);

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
    supabase
      .from("students")
      .select("id, first_name, last_name, outside_paused, group_members(group_id, group_kind)")
      .eq("is_active", true)
      .then(check),
    getLocations(supabase),
    getGroups(supabase),
    // Whether a Uni plan is on file is current, like membership; whether Holiday mode pauses
    // every plan is read at the shown instant.
    uniPlan.missing(supabase, instant),
    holiday.at(supabase, instant),
  ]);

  const groupId = groupFilter(group, groups);

  const studentById = new Map(students.data.map((s) => [s.id, s]));

  const rows: BoardStudent[] = [...nowById.values()].flatMap((now) => {
    const s = studentById.get(now.studentId);
    if (!s) return [];
    return [
      {
        id: s.id,
        name: t("common.fullName", { first: s.first_name, last: s.last_name }),
        outsidePaused: s.outside_paused,
        groupIds: s.group_members.map((m) => m.group_id),
        // Clubs don't split a room.
        groupId: groupOf(s.group_members),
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
      groupId={groupId}
      instant={instant.toISOString()}
      localValue={dateToLocal(instant)}
      isLive={isLive}
      holidayMode={holidayMode}
      seasonName={settings.active_season?.name ?? null}
      days={days}
    />
  );
}

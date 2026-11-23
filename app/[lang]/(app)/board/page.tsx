import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import * as board from "@/lib/board";
import { getGroups, getLocations, getSettings } from "@/lib/data";
import { groupOf } from "@/lib/membership";
import * as uniPlan from "@/lib/uni-plan";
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
  const tz = settings.timezone;

  const isLive = typeof at !== "string" || at === "";
  let instant = new Date();
  if (!isLive) {
    try {
      instant = localToDate(at, tz);
    } catch {
      // Invalid ?at= value: fall back to now.
    }
  }

  // The shown day for every student, for the card previews. Not awaited: it streams in after
  // the board, and a failure only means the previews say so.
  const days: Promise<BoardDays> = board
    .day(supabase, instant)
    .then((byStudent) => Object.fromEntries(byStudent))
    .catch(() => null);

  const [nowById, nextById, students, locations, groups, uniPlanMissing] = await Promise.all([
    board.now(supabase, instant),
    board.next(supabase, instant),
    // Membership (Groups and Clubs) is current, not dated: the Group filter uses today's members at
    // any shown instant.
    supabase
      .from("students")
      .select("id, first_name, last_name, outside_paused, group_members(group_id, group_kind)")
      .eq("is_active", true)
      .then(check),
    getLocations(supabase),
    getGroups(supabase),
    // Current, like membership: whether a Uni plan is on file now, at any shown instant.
    uniPlan.missing(supabase),
  ]);

  // The Group filter, for a Group or a Club (one id space). A malformed id, or one that no longer
  // exists (an old bookmark), shows the whole board.
  const wanted = parseId(Array.isArray(group) ? group[0] : group);
  const groupId = groups.some((g) => g.id === wanted) ? wanted : null;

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
      timezone={tz}
      instant={instant.toISOString()}
      localValue={dateToLocal(instant, tz)}
      isLive={isLive}
      holidayMode={settings.holiday_mode}
      seasonName={settings.active_season?.name ?? null}
      days={days}
    />
  );
}

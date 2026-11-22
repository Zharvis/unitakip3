import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import { blockDescriber } from "@/lib/block";
import { getLocations, getNextBlocks, getSettings } from "@/lib/data";
import { dateToLocal, localDayKey, localToDate } from "@/lib/time";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { BoardView, type BoardStudent } from "./board-view";
import type { BoardDays, DayBlock } from "./day-preview";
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

  const locationsPromise = getLocations(supabase);
  const groupsPromise = supabase.from("groups").select("id, name, color, kind").then(check).then((r) => r.data);
  const describePromise = Promise.all([locationsPromise, groupsPromise]).then(([locations, groups]) =>
    blockDescriber({ locations, groups }),
  );
  // The shown day for every student, for the card previews. Not awaited: it streams in after
  // the board, and a failure only means the previews say so.
  const day = localDayKey(instant, tz);
  const days: Promise<BoardDays> = Promise.all([
    supabase.rpc("board_week", { p_at: instant.toISOString() }).then(check),
    describePromise,
  ])
    .then(([{ data }, describe]) => {
      const byStudent: Record<number, DayBlock[]> = {};
      for (const r of data) {
        if (localDayKey(r.starts_at, tz) !== day) continue;
        (byStudent[r.student_id] ??= []).push({ startsAt: r.starts_at, endsAt: r.ends_at, block: describe(r) });
      }
      return byStudent;
    })
    .catch(() => null);

  const [board, students, locations, groups, describeBlock, nextById] = await Promise.all([
    supabase.rpc("board_at", { p_at: instant.toISOString() }).then(check),
    // Membership (Groups and Clubs) is current, not dated: the Group filter uses today's members at
    // any shown instant.
    supabase
      .from("students")
      .select("id, first_name, last_name, outside_paused, group_members(group_id)")
      .eq("is_active", true)
      .then(check),
    locationsPromise,
    groupsPromise,
    describePromise,
    getNextBlocks(supabase, instant, describePromise),
  ]);

  // The Group filter, for a Group or a Club (one id space). A malformed id, or one that no longer
  // exists (an old bookmark), shows the whole board.
  const wanted = parseId(Array.isArray(group) ? group[0] : group);
  const groupId = groups.some((g) => g.id === wanted) ? wanted : null;

  const studentById = new Map(students.data.map((s) => [s.id, s]));
  // Groups only: a student is in at most one, and Clubs don't split a room.
  const groupIds = new Set(groups.filter((g) => g.kind === "group").map((g) => g.id));

  const rows: BoardStudent[] = board.data.flatMap((b) => {
    const s = studentById.get(b.student_id);
    if (!s) return [];
    return [
      {
        id: s.id,
        name: t("common.fullName", { first: s.first_name, last: s.last_name }),
        outsidePaused: s.outside_paused,
        groupIds: s.group_members.map((m) => m.group_id),
        groupId: s.group_members.find((m) => groupIds.has(m.group_id))?.group_id ?? null,
        locationId: b.location_id ?? null,
        block: describeBlock(b),
        startsAt: b.starts_at ?? null,
        endsAt: b.ends_at ?? null,
        next: nextById.get(s.id),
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

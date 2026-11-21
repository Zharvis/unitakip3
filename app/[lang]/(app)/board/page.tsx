import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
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
  const { at } = await searchParams;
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
  const groupsPromise = supabase.from("groups").select("id, name, color").then(check).then((r) => r.data);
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

  const [board, students, locations, describeBlock, nextById] = await Promise.all([
    supabase.rpc("board_at", { p_at: instant.toISOString() }).then(check),
    supabase.from("students").select("id, first_name, last_name, outside_paused").eq("is_active", true).then(check),
    locationsPromise,
    describePromise,
    getNextBlocks(supabase, instant, describePromise),
  ]);

  const studentById = new Map(students.data.map((s) => [s.id, s]));

  const rows: BoardStudent[] = board.data.flatMap((b) => {
    const s = studentById.get(b.student_id);
    if (!s) return [];
    return [
      {
        id: s.id,
        name: t("common.fullName", { first: s.first_name, last: s.last_name }),
        outsidePaused: s.outside_paused,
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

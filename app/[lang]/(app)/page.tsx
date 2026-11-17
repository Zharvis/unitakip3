import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import { getLocations, getNextBlocks, getSettings } from "@/lib/data";
import { dateToLocal, localToDate } from "@/lib/time";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { BoardView, type BoardStudent } from "./board-view";

export const generateMetadata = pageTitle("nav.board");

export default async function BoardPage({ searchParams }: PageProps<"/[lang]">) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">{t("board.loading")}</p>}>
      <Board searchParams={searchParams} />
    </Suspense>
  );
}

async function Board({ searchParams }: { searchParams: PageProps<"/[lang]">["searchParams"] }) {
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
  const [board, students, locations, groups, nextById] = await Promise.all([
    supabase.rpc("board_at", { p_at: instant.toISOString() }).then(check),
    supabase.from("students").select("id, first_name, last_name, outside_paused").eq("is_active", true).then(check),
    locationsPromise,
    supabase.from("groups").select("id, name, color").then(check),
    getNextBlocks(supabase, instant, locationsPromise),
  ]);

  const studentById = new Map(students.data.map((s) => [s.id, s]));
  const groupById = new Map(groups.data.map((g) => [g.id, g]));

  const rows: BoardStudent[] = board.data.flatMap((b) => {
    const s = studentById.get(b.student_id);
    if (!s) return [];
    const group = b.group_id ? groupById.get(b.group_id) : undefined;
    return [
      {
        id: s.id,
        name: t("common.fullName", { first: s.first_name, last: s.last_name }),
        outsidePaused: s.outside_paused,
        locationId: b.location_id ?? null,
        title: b.title ?? null,
        source: b.source as BoardStudent["source"],
        groupName: group?.name ?? null,
        groupColor: group?.color ?? null,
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
        kind: l.kind,
        color: l.color,
        isFacility: l.role === "facility",
      }))}
      timezone={tz}
      instant={instant.toISOString()}
      localValue={dateToLocal(instant, tz)}
      isLive={isLive}
      holidayMode={settings.holiday_mode}
      seasonName={settings.active_season?.name ?? null}
    />
  );
}

import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { groupFilter } from "@/lib/group-kind";
import { dateToLocal, localToDate } from "@/lib/time";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { boardSnapshot } from "@/modules/schedules/board-now";
import { BoardView } from "./board-view";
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

  const snapshot = await boardSnapshot(supabase, t, instant);
  const groupPublicId = groupFilter(group, snapshot.groups)?.publicId ?? null;

  return <BoardView {...snapshot} groupPublicId={groupPublicId} localValue={dateToLocal(instant)} isLive={isLive} />;
}

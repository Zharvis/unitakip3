import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { parsePublicId } from "@/lib/action";
import { requireRollCallAccess } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as lists from "@/modules/attendance/lists";
import * as rollCalls from "@/modules/attendance/roll-calls";
import { board } from "@/modules/schedules";
import { DetailSkeleton } from "@/components/skeleton";
import { backLink } from "@/components/ui";
import { RollCallView } from "./roll-call-view";

export const generateMetadata = pageTitle("attendance.overview.title");

type Props = PageProps<"/[lang]/attendance/[id]">;

/**
 * Taking a Roll call: title dropdown, student filter dialog, student list grouped by Group, and
 * Save while open, Edit once saved. Staff take it; so does a Roll call taker (ADR 0008) on the Roll
 * calls dated today, without Blocks, the Location scope, deleting or links to a student's
 * attendance history.
 */
export default async function RollCallPage({ params }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <Link href="/attendance" className={`${backLink} mb-2`}>
        <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        {t("attendance.take.back")}
      </Link>
      <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
        <RollCall params={params} />
      </Suspense>
    </>
  );
}

async function RollCall({ params }: Pick<Props, "params">) {
  const publicId = parsePublicId((await params).id);
  if (publicId === null) notFound();
  const { supabase, user, isStaff } = await requireRollCallAccess();
  // Staff change any Roll call; a Roll call taker reads and changes the ones dated today, open or
  // saved (the database holds the rule, so any other is not found), and never scopes one by
  // Location (that reads the board).
  const reading = rollCalls.readByPublicId(supabase, publicId);
  const [rollCall, titles, usedToday, marks, active, groups, locations] = await Promise.all([
    reading,
    lists.titles(supabase),
    // The other Roll calls dated today, to tag their titles in the dropdown.
    reading.then((rc) => (rc ? rollCalls.usedToday(supabase, { except: rc.id }) : [])),
    lists.marks(supabase),
    rollCalls.activeStudents(supabase),
    rollCalls.groups(supabase),
    isStaff ? board.locations(supabase) : [],
  ]);
  if (!rollCall) notFound();

  return (
    <RollCallView
      rollCall={rollCall}
      titles={titles.map(({ id, name, usualTime, retiredAt }) => ({ id, name, usualTime, retiredAt }))}
      usedToday={usedToday}
      marks={marks.map(({ id, key, name, code, color, onTap, retiredAt }) => ({ id, key, name, code, color, onTap, retiredAt }))}
      groups={groups.filter((g) => g.kind === "group").map(({ id, name, color }) => ({ id, name, color }))}
      allGroups={groups.map(({ id, name, color, kind }) => ({ id, name, color, kind }))}
      locations={locations.map(({ id, name }) => ({ id, name }))}
      candidates={active}
      viewerId={user.id}
      staff={isStaff}
    />
  );
}

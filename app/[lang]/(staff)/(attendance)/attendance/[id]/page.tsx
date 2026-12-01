import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { parseId } from "@/lib/action";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/groups";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as lists from "@/modules/attendance/lists";
import * as rollCalls from "@/modules/attendance/roll-calls";
import { DetailSkeleton } from "@/components/skeleton";
import { backLink } from "@/components/ui";
import { RollCallView } from "./roll-call-view";

export const generateMetadata = pageTitle("attendance.overview.title");

type Props = PageProps<"/[lang]/attendance/[id]">;

/** Taking a Roll call: its students grouped by Group, a pill per active mark, and Save while it is open. */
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
  const id = parseId((await params).id);
  if (id === null) notFound();
  const { supabase, staff } = await requireStaff();
  const [rollCall, marks, active, groups] = await Promise.all([
    rollCalls.read(supabase, id),
    lists.marks(supabase),
    rollCalls.activeStudents(supabase),
    getGroups(supabase),
  ]);
  if (!rollCall) notFound();
  const inIt = new Set(rollCall.students.map((s) => s.studentId));

  return (
    <RollCallView
      rollCall={rollCall}
      marks={marks.map(({ id, key, name, color, retiredAt }) => ({ id, key, name, color, retiredAt }))}
      groups={groups.filter((g) => g.kind === "group").map(({ id, name, color }) => ({ id, name, color }))}
      addable={active.filter((s) => !inIt.has(s.id))}
      viewerId={staff.id}
    />
  );
}

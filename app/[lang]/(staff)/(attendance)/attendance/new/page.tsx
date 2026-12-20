import { Suspense } from "react";
import { requireRollCallAccess } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { DetailSkeleton } from "@/components/skeleton";
import * as lists from "@/modules/attendance/lists";
import { NewRollCallLaunch } from "./new-roll-call-launch";

export const generateMetadata = pageTitle("attendance.start.title");

/**
 * Direct entry point for starting a Roll call (e.g. from Home): checks that the viewer can take
 * Roll calls (staff or a Roll call taker) inside Suspense (for Cache Components prerendering) and
 * opens New roll call's title picker. Nothing is created until a title is confirmed, so prefetching
 * or opening the page never creates a row.
 */
export default async function NewRollCallPage() {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <Launch />
    </Suspense>
  );
}

async function Launch() {
  const { supabase } = await requireRollCallAccess();
  return <NewRollCallLaunch titles={await lists.titles(supabase)} />;
}

import { Suspense } from "react";
import { requireRollCallAccess } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { DetailSkeleton } from "@/components/skeleton";
import { InstantLaunch } from "./instant-launch";

export const generateMetadata = pageTitle("attendance.start.title");

/**
 * Direct entry point for starting a Roll call (e.g. from the Home tile): checks that the viewer
 * can take Roll calls (staff or a Roll call taker) inside Suspense (for Cache Components
 * prerendering) and immediately creates and opens a new Roll call on the client without mutating
 * during SSR/prefetch.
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
  await requireRollCallAccess();
  return <InstantLaunch />;
}

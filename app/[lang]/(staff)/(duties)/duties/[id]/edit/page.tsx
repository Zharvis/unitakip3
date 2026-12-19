import { Suspense } from "react";
import { PlanRedirect } from "../plan-redirect";

/** `/duties/[id]/edit`: an older link to a Scheduled or archived plan's editor (see PlanRedirect). */
export default function DutyPlanEditLinkPage({ params }: PageProps<"/[lang]/duties/[id]/edit">) {
  return (
    <Suspense>
      <PlanRedirect params={params} suffix="/edit" />
    </Suspense>
  );
}

import { Suspense } from "react";
import { PlanRedirect } from "./plan-redirect";

/** `/duties/[id]`: an older link to a Scheduled or archived plan (see PlanRedirect). */
export default function DutyPlanLinkPage({ params }: PageProps<"/[lang]/duties/[id]">) {
  // `params` is runtime data: read it only inside a Suspense boundary (Cache Components).
  return (
    <Suspense>
      <PlanRedirect params={params} suffix="" />
    </Suspense>
  );
}

import { pageTitle } from "@/lib/i18n/server";
import { GroupPlanPage } from "../../group-plan";

export const generateMetadata = pageTitle("groups.plan.title");

export default function Page({ params, searchParams }: PageProps<"/[lang]/groups/[id]/plan">) {
  return <GroupPlanPage kind="group" params={params} searchParams={searchParams} />;
}

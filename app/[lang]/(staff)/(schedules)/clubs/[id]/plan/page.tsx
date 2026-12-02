import { pageTitle } from "@/lib/i18n/server";
import { GroupPlanPage } from "../../../groups/group-plan";

export const generateMetadata = pageTitle("clubs.plan.title");

export default function Page({ params }: PageProps<"/[lang]/clubs/[id]/plan">) {
  return <GroupPlanPage kind="club" params={params} />;
}

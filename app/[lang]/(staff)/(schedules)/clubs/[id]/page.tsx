import { pageTitle } from "@/lib/i18n/server";
import { GroupDetailPage } from "../../groups/group-detail";

export const generateMetadata = pageTitle("clubs.pageTitle");

export default function Page({ params }: PageProps<"/[lang]/clubs/[id]">) {
  return <GroupDetailPage kind="club" params={params} />;
}

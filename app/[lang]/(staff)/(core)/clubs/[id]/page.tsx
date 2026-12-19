import { GroupDetailPage, groupTitle } from "../../groups/group-detail";

export const generateMetadata = groupTitle("club");

export default function Page({ params }: PageProps<"/[lang]/clubs/[id]">) {
  return <GroupDetailPage kind="club" params={params} />;
}

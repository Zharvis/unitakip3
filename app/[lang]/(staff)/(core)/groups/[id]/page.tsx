import { GroupDetailPage, groupTitle } from "../group-detail";

export const generateMetadata = groupTitle("group");

export default function Page({ params }: PageProps<"/[lang]/groups/[id]">) {
  return <GroupDetailPage kind="group" params={params} />;
}

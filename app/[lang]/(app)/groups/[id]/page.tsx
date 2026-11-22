import { pageTitle } from "@/lib/i18n/server";
import { GroupDetailPage } from "../group-detail";

export const generateMetadata = pageTitle("groups.pageTitle");

export default function Page({ params, searchParams }: PageProps<"/[lang]/groups/[id]">) {
  return <GroupDetailPage kind="group" params={params} searchParams={searchParams} />;
}

import { pageTitle } from "@/lib/i18n/server";
import { GroupListPage } from "./group-list";

export const generateMetadata = pageTitle("groups.navTitle");

export default function Page() {
  return <GroupListPage kind="group" />;
}

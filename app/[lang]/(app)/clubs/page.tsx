import { pageTitle } from "@/lib/i18n/server";
import { GroupListPage } from "../groups/group-list";

export const generateMetadata = pageTitle("clubs.navTitle");

export default function Page() {
  return <GroupListPage kind="club" />;
}

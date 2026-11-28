import { pageTitle } from "@/lib/i18n/server";
import { SharedNotificationSettingsPage } from "@/app/[lang]/inbox-shared";

export const generateMetadata = pageTitle("inbox.settings.title");

export default function StudentNotificationSettingsPage() {
  return <SharedNotificationSettingsPage shell="student" />;
}

import { requireStudent } from "@/lib/auth";
import { pageTitle } from "@/lib/i18n/server";
import { SharedNotificationSettingsPage } from "@/app/[lang]/inbox-shared";
import {
  checkSubscriptionAction,
  deleteSubscriptionAction,
  saveSubscriptionAction,
  togglePreferenceAction,
} from "./actions";

export const generateMetadata = pageTitle("inbox.settings.title");

export default function StudentNotificationSettingsPage() {
  return (
    <SharedNotificationSettingsPage
      shell="student"
      backHref="/me/inbox"
      requireSupabase={requireStudent}
      actions={{
        onSaveSubscription: saveSubscriptionAction,
        onDeleteSubscription: deleteSubscriptionAction,
        onCheckSubscription: checkSubscriptionAction,
        onTogglePreference: togglePreferenceAction,
      }}
    />
  );
}

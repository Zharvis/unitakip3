import { requireStaff } from "@/lib/auth";
import { pageTitle } from "@/lib/i18n/server";
import { SharedNotificationSettingsPage } from "@/app/[lang]/inbox-shared";
import {
  checkSubscriptionAction,
  deleteSubscriptionAction,
  saveSubscriptionAction,
  togglePreferenceAction,
} from "./actions";

export const generateMetadata = pageTitle("inbox.settings.title");

export default function StaffNotificationSettingsPage() {
  return (
    <SharedNotificationSettingsPage
      shell="staff"
      backHref="/inbox"
      requireSupabase={requireStaff}
      actions={{
        onSaveSubscription: saveSubscriptionAction,
        onDeleteSubscription: deleteSubscriptionAction,
        onCheckSubscription: checkSubscriptionAction,
        onTogglePreference: togglePreferenceAction,
      }}
    />
  );
}

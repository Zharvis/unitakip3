import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { buildNotificationSettingsGroups } from "@/lib/notifications";
import {
  getVapidPublicKey,
  listNotificationPreferences,
} from "@/lib/notifications-server";
import { PageHeader } from "@/components/ui";
import { ListSkeleton } from "@/components/skeleton";
import { NotificationSettingsView } from "@/components/notification-settings-view";
import { notifications } from "@/modules/registry";
import {
  checkSubscriptionAction,
  deleteSubscriptionAction,
  saveSubscriptionAction,
  togglePreferenceAction,
} from "./actions";

export const generateMetadata = pageTitle("inbox.settings.title");

export default async function StaffNotificationSettingsPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("inbox.settings.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
        <StaffNotificationSettings />
      </Suspense>
    </>
  );
}

async function StaffNotificationSettings() {
  const [{ supabase }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const overrides = await listNotificationPreferences(supabase);
  const groups = buildNotificationSettingsGroups(notifications, "staff", overrides, i18n);

  return (
    <NotificationSettingsView
      backHref="/inbox"
      vapidPublicKey={getVapidPublicKey()}
      groups={groups}
      onSaveSubscription={saveSubscriptionAction}
      onDeleteSubscription={deleteSubscriptionAction}
      onCheckSubscription={checkSubscriptionAction}
      onTogglePreference={togglePreferenceAction}
    />
  );
}

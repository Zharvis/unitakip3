import { Suspense } from "react";
import { LanguageSwitcher } from "@/components/language-switcher";
import { NotificationSettingsView } from "@/components/notification-settings-view";
import { SettingSummary, SettingsGroup, SettingsGroups } from "@/components/settings-layout";
import { ListSkeleton } from "@/components/skeleton";
import { ThemePicker } from "@/components/theme-picker";
import { PageHeader } from "@/components/ui";
import { isFacilityAdminRole, shellOf } from "@/lib/access";
import { requireStudent, requireUser } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { buildNotificationSettingsGroups } from "@/lib/notifications";
import { getVapidPublicKey, listNotificationPreferences } from "@/lib/notifications-server";
import { notifications } from "@/modules/registry";

export const generateMetadata = pageTitle("settings.title");

/**
 * Settings: every User's own page, for staff, Student accounts and Guests alike. Account (read-only),
 * Language, Appearance (this device), Notifications (this device's push card and the per-kind
 * toggles, only the kinds this User can receive; not for System admins), and the app's version.
 * Nothing in it is facility-wide (that is Administration).
 */
export default async function SettingsPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("settings.title")} />
      {/* The access check reads the request, so it streams in rather than blocking the page. */}
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
        <Sections />
      </Suspense>
    </>
  );
}

async function Sections() {
  const [{ supabase, user }, i18n] = await Promise.all([requireUser(), getI18n()]);
  const { t } = i18n;
  const shell = shellOf(user);
  // An account without access leaves, like from any Student page.
  if (shell === null && user.role !== "system_admin") await requireStudent();
  const groups = shell === null
    ? null
    : buildNotificationSettingsGroups(
        notifications,
        shell,
        await listNotificationPreferences(supabase),
        i18n,
        { facilityAdmin: isFacilityAdminRole(user.role), moduleAccess: user.moduleAccess },
      );

  return (
    <SettingsGroups>
      <SettingsGroup id="account" title={t("settings.account")}>
        <div className="py-3">
          <SettingSummary label={t("settings.name")} value={user.fullName || "–"} />
        </div>
        <div className="py-3">
          <SettingSummary label={t("settings.email")} value={user.email} />
        </div>
        <div className="py-3">
          <SettingSummary
            label={t("settings.role")}
            value={t(`roles.${user.role}`)}
          />
        </div>
      </SettingsGroup>
      <SettingsGroup id="language" title={t("settings.language")}>
        <div className="py-3">
          <SettingSummary
            label={t("common.language")}
            description={t("settings.languageNote")}
            value={<LanguageSwitcher />}
          />
        </div>
      </SettingsGroup>
      <SettingsGroup id="appearance" title={t("settings.appearance")}>
        <div className="py-3">
          <SettingSummary label={t("settings.theme")} description={t("settings.appearanceNote")} value={<ThemePicker />} />
        </div>
      </SettingsGroup>
      {groups !== null && (
        <SettingsGroup id="notifications" title={t("settings.notifications")} bare>
          <NotificationSettingsView vapidPublicKey={getVapidPublicKey()} groups={groups} />
        </SettingsGroup>
      )}
      <SettingsGroup id="about" title={t("settings.about")}>
        <div className="py-3">
          <SettingSummary label={t("settings.version")} value={process.env.APP_VERSION} />
        </div>
      </SettingsGroup>
    </SettingsGroups>
  );
}

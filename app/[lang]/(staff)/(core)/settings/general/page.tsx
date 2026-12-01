import { Suspense } from "react";
import { ListSkeleton } from "@/components/skeleton";
import { PageHeader } from "@/components/ui";
import { SettingSummary, SettingsGroup, SettingsGroups } from "@/components/settings-layout";
import { ThemePicker } from "@/components/theme-picker";
import { requireStaff } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";

export const generateMetadata = pageTitle("settings.title");

/**
 * Settings' General category: the Core's settings. For now only this device's Appearance, which
 * anyone changes in place (it touches no one else), and the app's version.
 */
export default async function GeneralSettingsPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("settings.general")} />
      {/* The access check reads the request, so it streams in rather than blocking the page. */}
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={2} />}>
        <General />
      </Suspense>
    </>
  );
}

async function General() {
  const [, { t }] = await Promise.all([requireStaff(), getI18n()]);
  return (
    <SettingsGroups>
      <SettingsGroup id="appearance" title={t("settings.appearance")}>
        <div className="py-3">
          <SettingSummary label={t("settings.theme")} description={t("settings.appearanceNote")} value={<ThemePicker />} />
        </div>
      </SettingsGroup>
      <SettingsGroup id="about" title={t("settings.about")}>
        <div className="py-3">
          <SettingSummary label={t("settings.version")} value={process.env.APP_VERSION} />
        </div>
      </SettingsGroup>
    </SettingsGroups>
  );
}

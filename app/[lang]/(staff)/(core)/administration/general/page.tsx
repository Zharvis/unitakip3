import { Suspense } from "react";
import { SettingsEditorScope } from "@/components/settings-editor";
import { ListSkeleton } from "@/components/skeleton";
import { PageHeader } from "@/components/ui";
import { SettingSummary, SettingsGroup, SettingsGroups } from "@/components/settings-layout";
import { ThemePicker } from "@/components/theme-picker";
import { requireStaff } from "@/lib/auth";
import * as cycles from "@/lib/cycles-server";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { CycleRows } from "./cycles";

export const generateMetadata = pageTitle("administration.title");

/**
 * Administration's General category: the Core's settings — facility Cycles (editable by admins), this
 * device's Appearance (saved locally), and the app's version.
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
  const [{ supabase, staff }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const { t } = i18n;
  const allCycles = await cycles.list(supabase);
  const isAdmin = staff.role === "admin";

  return (
    <SettingsEditorScope>
      <SettingsGroups>
        <SettingsGroup id="cycles" title={t("settings.cycles.title")} description={t("settings.cycles.note")}>
          <CycleRows cycles={allCycles} isAdmin={isAdmin} i18n={i18n} />
        </SettingsGroup>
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
    </SettingsEditorScope>
  );
}

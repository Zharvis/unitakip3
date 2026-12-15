import { Suspense } from "react";
import { SettingsEditorScope } from "@/components/settings-editor";
import { ListSkeleton } from "@/components/skeleton";
import { PageHeader } from "@/components/ui";
import { SettingsGroup, SettingsGroups } from "@/components/settings-layout";
import { requireStaff } from "@/lib/auth";
import * as cycles from "@/lib/cycles-server";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { CycleRows } from "./cycles";

export const generateMetadata = pageTitle("administration.title");

/**
 * Administration's General category: the Core's settings — facility Cycles (editable by admins). Appearance and
 * the app's version are in Settings, every User's own page.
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
      </SettingsGroups>
    </SettingsEditorScope>
  );
}

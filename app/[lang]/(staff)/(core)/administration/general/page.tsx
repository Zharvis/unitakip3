import { Suspense } from "react";
import { SettingsEditorScope } from "@/components/settings-editor";
import { ListSkeleton } from "@/components/skeleton";
import { PageHeader } from "@/components/ui";
import { SettingSummary, SettingsGroup, SettingsGroups } from "@/components/settings-layout";
import { isFacilityAdminRole } from "@/lib/access";
import { requireStaff } from "@/lib/auth";
import * as cycles from "@/lib/cycles-server";
import * as facilities from "@/lib/facilities";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { CycleRows } from "./cycles";
import { FacilityCodeRow } from "./facility-code-card";

export const generateMetadata = pageTitle("administration.title");

/**
 * Administration's General category: the Core's settings — Facility code (for facility admins) and
 * facility Cycles (editable by facility admins). Appearance and the app's version are in Settings,
 * every User's own page.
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
  const isAdmin = isFacilityAdminRole(staff.role);
  const [allCycles, facilityCode] = await Promise.all([
    cycles.list(supabase),
    isAdmin ? facilities.getFacilityCode(supabase) : Promise.resolve(null),
  ]);

  return (
    <SettingsEditorScope>
      <SettingsGroups>
        {isAdmin && facilityCode !== null && (
          <SettingsGroup id="facility" title={t("settings.facility.title")} description={t("settings.facility.note")}>
            <div className="py-3">
              <SettingSummary label={t("settings.facility.nameLabel")} value={staff.facilityName ?? "–"} />
            </div>
            <div className="py-3">
              <FacilityCodeRow initialCode={facilityCode} />
            </div>
          </SettingsGroup>
        )}
        <SettingsGroup id="cycles" title={t("settings.cycles.title")} description={t("settings.cycles.note")}>
          <CycleRows cycles={allCycles} isAdmin={isAdmin} i18n={i18n} />
        </SettingsGroup>
      </SettingsGroups>
    </SettingsEditorScope>
  );
}

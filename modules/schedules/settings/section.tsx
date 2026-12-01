import { X } from "lucide-react";
import { SubmitButton } from "@/components/action-form";
import {
  EditorAction,
  EditorActions,
  EditorForm,
  SettingsRow,
} from "@/components/settings-editor";
import {
  SettingSummary,
  SettingsGroup,
  SettingsGroups,
} from "@/components/settings-layout";
import { Badge, input, label } from "@/components/ui";
import { DateInput } from "@/components/date-time-inputs";
import type { SettingsSectionProps } from "@/modules/registry";
import { getLocations, getSettings } from "../data";
import * as holiday from "../holiday";
import {
  setHolidayMode,
  setUniPlansExpectedFrom,
} from "./actions";
import { HolidayPeriodRows } from "./holiday-periods";
import { LocationRows } from "./locations";

/**
 * Schedules' category of Settings, in three groups: Holidays (Holiday mode and Holiday periods),
 * Uni plans (Uni plans expected from) and Locations. Everyone reads them; admins change them behind
 * each row's Edit button (the Server Actions check it again).
 */
export async function SchedulesSettings({ supabase, i18n, viewer }: SettingsSectionProps) {
  const { t, f } = i18n;
  const isAdmin = viewer.role === "admin";
  const [settings, periods, locations] = await Promise.all([
    getSettings(supabase),
    holiday.list(supabase),
    getLocations(supabase),
  ]);
  const expectedFrom = settings.uni_plans_expected_from;
  // What admins get on a row; staff get none, so no Edit button.
  const adminOnly = (editor: React.ReactNode) => (isAdmin ? editor : undefined);

  return (
    <SettingsGroups>
      <SettingsGroup id="holidays" title={t("settings.holidays")}>
        <SettingsRow
          id="holiday-mode"
          editLabel={t("settings.editEntry", { name: t("settings.holidayMode") })}
          editor={adminOnly(
            <EditorForm action={setHolidayMode}>
              <fieldset className="flex flex-col gap-1">
                <legend className="sr-only">{t("settings.holidayMode")}</legend>
                {[true, false].map((on) => (
                  <label key={String(on)} className="flex cursor-pointer items-center gap-2 text-sm text-ink">
                    <input
                      type="radio"
                      name="on"
                      value={String(on)}
                      defaultChecked={settings.holiday_mode === on}
                      className="size-4"
                    />
                    {on ? t("settings.onOption") : t("settings.offOption")}
                  </label>
                ))}
              </fieldset>
            </EditorForm>,
          )}
        >
          <SettingSummary
            label={t("settings.holidayMode")}
            description={t("settings.holidayNote")}
            value={
              settings.holiday_mode ? (
                <Badge tone="amber">{t("settings.onBadge")}</Badge>
              ) : (
                <span className="text-mute">{t("settings.offOption")}</span>
              )
            }
          />
        </SettingsRow>
        <HolidayPeriodRows periods={periods} isAdmin={isAdmin} i18n={i18n} />
      </SettingsGroup>

      <SettingsGroup id="uni-plans" title={t("settings.uniPlans")}>
        <SettingsRow
          id="uni-plans-expected-from"
          editLabel={t("settings.editEntry", { name: t("settings.uniPlansExpectedFrom") })}
          editor={adminOnly(
            <>
              <EditorForm action={setUniPlansExpectedFrom}>
                <label className={label}>
                  {t("settings.uniPlansExpectedFrom")}
                  <DateInput name="date" required defaultValue={expectedFrom ?? ""} className={input} />
                </label>
              </EditorForm>
              {expectedFrom && (
                <EditorActions>
                  <EditorAction action={setUniPlansExpectedFrom}>
                    <input type="hidden" name="date" value="" />
                    <SubmitButton variant="ghost">
                      <X aria-hidden />
                      {t("settings.clearDate")}
                    </SubmitButton>
                  </EditorAction>
                </EditorActions>
              )}
            </>,
          )}
        >
          <SettingSummary
            label={t("settings.uniPlansExpectedFrom")}
            description={t("settings.uniPlansExpectedFromNote")}
            value={expectedFrom ? f.isoDate(expectedFrom) : <span className="text-mute">{t("settings.notSet")}</span>}
          />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup
        id="locations"
        title={t("locations.title")}
        description={t.rich("locations.intro", { b: (chunks) => <strong>{chunks}</strong> })}
      >
        <LocationRows locations={locations} isAdmin={isAdmin} t={t} />
      </SettingsGroup>
    </SettingsGroups>
  );
}

import { ArrowDown, ArrowUp, Trash2, X } from "lucide-react";
import { SubmitButton } from "@/components/action-form";
import { AddRow, EditorAction, EditorActions, EditorForm, SettingsRow } from "@/components/settings-editor";
import {
  EntrySummary,
  SettingSummary,
  SettingsEmpty,
  SettingsGroup,
  SettingsGroups,
  SettingsSubheading,
} from "@/components/settings-layout";
import { Badge, input, label } from "@/components/ui";
import { DateInput } from "@/components/date-time-inputs";
import type { SettingsSectionProps } from "@/modules/registry";
import { getLocations, getSeasons, getSettings } from "../data";
import * as holiday from "../holiday";
import {
  createSeason,
  deleteSeason,
  moveSeason,
  renameSeason,
  setActiveSeason,
  setHolidayMode,
  setUniPlansExpectedFrom,
} from "./actions";
import { HolidayPeriodRows } from "./holiday-periods";
import { LocationRows } from "./locations";

/**
 * Schedules' category of Settings, in four groups: Seasons (the Active season and the Seasons),
 * Holidays (Holiday mode and Holiday periods), Uni plans (Uni plans expected from) and Locations.
 * Everyone reads them; admins change them behind each row's Edit button (the Server Actions check
 * it again).
 */
export async function SchedulesSettings({ supabase, i18n, viewer }: SettingsSectionProps) {
  const { t, f } = i18n;
  const isAdmin = viewer.role === "admin";
  const [settings, seasons, periods, locations] = await Promise.all([
    getSettings(supabase),
    getSeasons(supabase),
    holiday.list(supabase),
    getLocations(supabase),
  ]);
  const expectedFrom = settings.uni_plans_expected_from;
  // What admins get on a row; staff get none, so no Edit button.
  const admin = (editor: React.ReactNode) => (isAdmin ? editor : undefined);

  return (
    <SettingsGroups>
      <SettingsGroup id="seasons" title={t("settings.seasons")} description={t("settings.seasonsNote")}>
        <SettingsRow
          id="active-season"
          editLabel={t("settings.editEntry", { name: t("settings.activeSeason") })}
          editor={admin(
            <EditorForm action={setActiveSeason}>
              <label className={label}>
                {t("settings.activeSeason")}
                <select name="season_id" defaultValue={settings.active_season_id ?? ""} className={input}>
                  <option value="">{t("settings.noneOption")}</option>
                  {seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            </EditorForm>,
          )}
        >
          <SettingSummary
            label={t("settings.activeSeason")}
            description={t("settings.activeSeasonNote")}
            value={settings.active_season?.name ?? <span className="text-mute">{t("common.none")}</span>}
          />
        </SettingsRow>

        <SettingsSubheading>{t("settings.allSeasons")}</SettingsSubheading>
        {seasons.length === 0 && <SettingsEmpty>{t("settings.noSeasons")}</SettingsEmpty>}
        {seasons.map((s, i) => (
          <SettingsRow
            key={s.id}
            id={`season-${s.id}`}
            editLabel={t("settings.editEntry", { name: s.name })}
            editor={admin(
              <>
                <EditorForm action={renameSeason}>
                  <input type="hidden" name="id" value={s.id} />
                  <label className={label}>
                    {t("common.name")}
                    <input name="name" required defaultValue={s.name} className={input} />
                  </label>
                </EditorForm>
                <EditorActions>
                  <EditorAction action={moveSeason} stayOpen className="flex flex-wrap gap-2">
                    <input type="hidden" name="id" value={s.id} />
                    <SubmitButton name="direction" value="up" variant="ghost" disabled={i === 0}>
                      <ArrowUp aria-hidden />
                      {t("settings.moveUp")}
                    </SubmitButton>
                    <SubmitButton name="direction" value="down" variant="ghost" disabled={i === seasons.length - 1}>
                      <ArrowDown aria-hidden />
                      {t("settings.moveDown")}
                    </SubmitButton>
                  </EditorAction>
                  <EditorAction
                    action={deleteSeason}
                    confirm={t("settings.deleteSeasonConfirm", { name: s.name })}
                    className="ms-auto"
                  >
                    <input type="hidden" name="id" value={s.id} />
                    <SubmitButton variant="danger">
                      <Trash2 aria-hidden />
                      {t("settings.deleteSeason")}
                    </SubmitButton>
                  </EditorAction>
                </EditorActions>
              </>,
            )}
          >
            <EntrySummary>
              <span className="font-medium">{s.name}</span>
              {s.id === settings.active_season_id && <Badge tone="blue">{t("settings.active")}</Badge>}
            </EntrySummary>
          </SettingsRow>
        ))}
        {isAdmin && (
          <AddRow
            id="add-season"
            label={t("settings.addSeason")}
            editor={
              <EditorForm action={createSeason} saveLabel={t("common.add")}>
                {/* New seasons go last; the editor moves them. */}
                <input type="hidden" name="sort_order" value={seasons.length + 1} />
                <label className={label}>
                  {t("common.name")}
                  <input name="name" required placeholder={t("settings.seasonPlaceholder")} className={input} />
                </label>
              </EditorForm>
            }
          />
        )}
      </SettingsGroup>

      <SettingsGroup id="holidays" title={t("settings.holidays")}>
        <SettingsRow
          id="holiday-mode"
          editLabel={t("settings.editEntry", { name: t("settings.holidayMode") })}
          editor={admin(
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
          editor={admin(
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

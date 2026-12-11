import { Trash2 } from "lucide-react";
import { type HolidayPeriod, currentAndUpcoming, holidayPeriodLabel } from "../holiday-period";
import type { I18n } from "@/lib/i18n/core";
import { localDayKey } from "@/lib/time";
import { SubmitButton } from "@/components/action-form";
import { DateInput } from "@/components/date-time-inputs";
import { AddRow, EditorAction, EditorActions, EditorForm, SettingsRow } from "@/components/settings-editor";
import { EntrySummary, SettingsEmpty, SettingsSubheading } from "@/components/settings-layout";
import { Badge, input } from "@/components/ui";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { createHolidayPeriod, deleteHolidayPeriod, updateHolidayPeriod } from "./holiday-period-actions";

/**
 * The Holiday periods in Settings' Holidays group: the current and upcoming periods by first day,
 * those in effect today marked; past ones are left out (History keeps them). Admins edit, delete
 * and add them; other staff read them.
 */
export function HolidayPeriodRows({
  periods: all,
  isAdmin,
  i18n,
}: {
  periods: readonly HolidayPeriod[];
  isAdmin: boolean;
  i18n: Pick<I18n, "t" | "f">;
}) {
  const { t } = i18n;
  const today = localDayKey(new Date());
  const periods = currentAndUpcoming(all, today);

  return (
    <>
      <SettingsSubheading description={t("settings.holidayPeriods.note")}>
        {t("settings.holidayPeriods.title")}
      </SettingsSubheading>
      {periods.length === 0 && <SettingsEmpty>{t("settings.holidayPeriods.empty")}</SettingsEmpty>}
      {periods.map((p) => {
        const name = holidayPeriodLabel(i18n, p);
        return (
          <SettingsRow
            key={p.id}
            id={`holiday-period-${p.id}`}
            editLabel={t("settings.editEntry", { name })}
            editor={
              isAdmin ? (
                <>
                  <EditorForm action={updateHolidayPeriod}>
                    <input type="hidden" name="id" value={p.id} />
                    <PeriodFields t={t} p={p} />
                  </EditorForm>
                  <EditorActions>
                    <EditorAction
                      action={deleteHolidayPeriod}
                      confirm={t("settings.holidayPeriods.deleteConfirm", { period: name })}
                      className="ms-auto"
                    >
                      <input type="hidden" name="id" value={p.id} />
                      <SubmitButton variant="danger">
                        <Trash2 aria-hidden />
                        {t("settings.holidayPeriods.delete")}
                      </SubmitButton>
                    </EditorAction>
                  </EditorActions>
                </>
              ) : undefined
            }
          >
            <EntrySummary>
              <span className="font-medium">{name}</span>
              {p.firstDay <= today && <Badge tone="amber">{t("settings.holidayPeriods.inEffect")}</Badge>}
            </EntrySummary>
          </SettingsRow>
        );
      })}
      {isAdmin && (
        <AddRow
          id="add-holiday-period"
          label={t("settings.holidayPeriods.addTitle")}
          editor={
            <EditorForm action={createHolidayPeriod} saveLabel={t("common.add")}>
              <PeriodFields t={t} />
            </EditorForm>
          }
        />
      )}
    </>
  );
}

function PeriodFields({ t, p }: { t: I18n["t"]; p?: HolidayPeriod }) {
  return (
    <>
      <Field>
        <FieldLabel>{t("settings.holidayPeriods.firstDay")}</FieldLabel>
        <DateInput name="first_day" required defaultValue={p?.firstDay} className={input} />
      </Field>
      <Field>
        <FieldLabel>{t("settings.holidayPeriods.lastDay")}</FieldLabel>
        <DateInput name="last_day" required defaultValue={p?.lastDay} className={input} />
      </Field>
      <Field>
        <FieldLabel>{t("common.name")}</FieldLabel>
        <Input name="name" defaultValue={p?.name ?? ""} placeholder={t("common.optional")} />
      </Field>
    </>
  );
}

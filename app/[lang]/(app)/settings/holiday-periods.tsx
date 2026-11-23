import { Plus, Save, Trash2 } from "lucide-react";
import * as holiday from "@/lib/holiday";
import { type HolidayPeriod, holidayPeriodLabel } from "@/lib/holiday-period";
import type { I18n } from "@/lib/i18n/core";
import { localDayKey } from "@/lib/time";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DateInput } from "@/components/date-time-inputs";
import { Badge, Card, Empty, input, label } from "@/components/ui";
import { createHolidayPeriod, deleteHolidayPeriod, updateHolidayPeriod } from "./holiday-period-actions";

/**
 * The Holiday periods section of Settings: every period by first day, the one in effect today
 * marked. Admins edit, delete and add them; other staff see them read-only.
 */
export async function HolidayPeriodsSection({
  supabase,
  isAdmin,
  i18n,
  className = "",
}: {
  supabase: Parameters<typeof holiday.list>[0];
  isAdmin: boolean;
  i18n: Pick<I18n, "t" | "f">;
  className?: string;
}) {
  const { t } = i18n;
  const periods = await holiday.list(supabase);
  const today = localDayKey(new Date());
  const status = (p: HolidayPeriod) =>
    p.firstDay <= today && today <= p.lastDay ? (
      <Badge tone="amber">{t("settings.holidayPeriods.inEffect")}</Badge>
    ) : p.lastDay < today ? (
      <Badge>{t("settings.holidayPeriods.over")}</Badge>
    ) : null;

  return (
    <div className={className}>
      <Card title={t("settings.holidayPeriods.title")}>
        <p className="mb-3 text-sm text-mute">{t("settings.holidayPeriods.note")}</p>
        {periods.length === 0 ? (
          <Empty>{t("settings.holidayPeriods.empty")}</Empty>
        ) : (
          <ul className={`flex flex-col divide-y divide-line ${isAdmin ? "mb-4" : ""}`}>
            {periods.map((p) =>
              isAdmin ? (
                <li key={p.id} className="flex flex-wrap items-end gap-3 py-3">
                  <ActionForm action={updateHolidayPeriod} className="flex flex-wrap items-end gap-3">
                    <input type="hidden" name="id" value={p.id} />
                    <PeriodFields t={t} p={p} />
                    <SubmitButton variant="secondary">
                      <Save aria-hidden />
                      {t("common.save")}
                    </SubmitButton>
                  </ActionForm>
                  {status(p)}
                  <ActionForm
                    action={deleteHolidayPeriod}
                    confirm={t("settings.holidayPeriods.deleteConfirm", { period: holidayPeriodLabel(i18n, p) })}
                    className="ms-auto"
                  >
                    <input type="hidden" name="id" value={p.id} />
                    <SubmitButton variant="dangerIcon" title={t("settings.holidayPeriods.delete")}>
                      <Trash2 aria-hidden />
                    </SubmitButton>
                  </ActionForm>
                </li>
              ) : (
                <li key={p.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                  <span className="font-medium">{holidayPeriodLabel(i18n, p)}</span>
                  {status(p)}
                </li>
              ),
            )}
          </ul>
        )}
        {isAdmin && (
          <div className="border-t border-line pt-4">
            <h3 className="mb-2 text-sm font-bold">{t("settings.holidayPeriods.addTitle")}</h3>
            <ActionForm action={createHolidayPeriod} resetOnSuccess className="flex flex-wrap items-end gap-3">
              <PeriodFields t={t} />
              <SubmitButton>
                <Plus aria-hidden />
                {t("common.add")}
              </SubmitButton>
            </ActionForm>
          </div>
        )}
      </Card>
    </div>
  );
}

function PeriodFields({ t, p }: { t: I18n["t"]; p?: HolidayPeriod }) {
  return (
    <>
      <label className={label}>
        {t("settings.holidayPeriods.firstDay")}
        <DateInput name="first_day" required defaultValue={p?.firstDay} className={input} />
      </label>
      <label className={label}>
        {t("settings.holidayPeriods.lastDay")}
        <DateInput name="last_day" required defaultValue={p?.lastDay} className={input} />
      </label>
      <label className={label}>
        {t("common.name")}
        <input name="name" defaultValue={p?.name ?? ""} placeholder={t("common.optional")} className={input} />
      </label>
    </>
  );
}

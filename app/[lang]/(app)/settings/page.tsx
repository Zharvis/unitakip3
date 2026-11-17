import { Suspense } from "react";
import { Plus, Save, Sun, SunDim, Trash2 } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import { getSeasons, getSettings } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty, PageHeader, input, label } from "@/components/ui";
import { createSeason, deleteSeason, setActiveSeason, setHolidayMode, setRole, setTimezone } from "./actions";

export const generateMetadata = pageTitle("settings.title");

export default async function SettingsPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("settings.title")} />
      <Suspense fallback={<Empty>{t("common.loading")}</Empty>}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const [{ supabase, staff }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const isAdmin = staff.role === "admin";
  const [settings, seasons, profiles] = await Promise.all([
    getSettings(supabase),
    getSeasons(supabase),
    supabase.from("profiles").select("id, full_name, email, role, created_at").order("created_at").then(check),
  ]);

  if (!isAdmin) {
    return (
      <Card>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-slate-500">{t("settings.activeSeason")}</dt>
          <dd>{settings.active_season?.name ?? t("common.none")}</dd>
          <dt className="text-slate-500">{t("settings.holidayMode")}</dt>
          <dd>{settings.holiday_mode ? t("settings.on") : t("settings.off")}</dd>
          <dt className="text-slate-500">{t("settings.timezone")}</dt>
          <dd>{settings.timezone}</dd>
        </dl>
        <p className="mt-4 text-sm text-slate-500">{t("settings.adminOnly")}</p>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card title={t("settings.holidayMode")}>
        <p className="mb-3 text-sm text-slate-500">{t("settings.holidayNote")}</p>
        <ActionForm action={setHolidayMode} className="flex items-center gap-3">
          <input type="hidden" name="on" value={String(!settings.holiday_mode)} />
          {settings.holiday_mode ? <Badge tone="amber">{t("settings.onBadge")}</Badge> : <Badge>{t("settings.off")}</Badge>}
          <SubmitButton variant={settings.holiday_mode ? "primary" : "secondary"}>
            {settings.holiday_mode ? <SunDim aria-hidden /> : <Sun aria-hidden />}
            {settings.holiday_mode ? t("settings.endHoliday") : t("settings.startHoliday")}
          </SubmitButton>
        </ActionForm>
      </Card>

      <Card title={t("settings.activeSeason")}>
        <p className="mb-3 text-sm text-slate-500">{t("settings.activeSeasonNote")}</p>
        <ActionForm action={setActiveSeason} className="flex flex-wrap items-end gap-3">
          <select name="season_id" defaultValue={settings.active_season_id ?? ""} className={input}>
            <option value="">{t("settings.noneOption")}</option>
            {seasons.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <SubmitButton variant="secondary">{t("settings.switch")}</SubmitButton>
        </ActionForm>
      </Card>

      <Card title={t("settings.seasons")}>
        {seasons.length === 0 ? (
          <Empty>{t("settings.noSeasons")}</Empty>
        ) : (
          <ul className="mb-4 flex flex-col divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {seasons.map((s) => (
              <li key={s.id} className="flex items-center gap-2 py-1.5">
                <span className="font-medium">{s.name}</span>
                {s.id === settings.active_season_id && <Badge tone="blue">{t("settings.active")}</Badge>}
                <ActionForm
                  action={deleteSeason}
                  confirm={t("settings.deleteSeasonConfirm", { name: s.name })}
                  className="ms-auto"
                >
                  <input type="hidden" name="id" value={s.id} />
                  <SubmitButton variant="dangerIcon" title={t("settings.deleteSeason")}>
                    <Trash2 aria-hidden />
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
        <ActionForm action={createSeason} resetOnSuccess className="flex flex-wrap items-end gap-3">
          <label className={label}>
            {t("common.name")}
            <input name="name" required placeholder={t("settings.seasonPlaceholder")} className={input} />
          </label>
          <label className={label}>
            {t("settings.order")}
            <input name="sort_order" type="number" defaultValue={seasons.length + 1} className={`${input} w-20`} />
          </label>
          <SubmitButton>
            <Plus aria-hidden />
            {t("settings.addSeason")}
          </SubmitButton>
        </ActionForm>
      </Card>

      <Card title={t("settings.timezone")}>
        <ActionForm action={setTimezone} className="flex flex-wrap items-end gap-3">
          <label className={label}>
            {t("settings.ianaTimezone")}
            <input name="timezone" required defaultValue={settings.timezone} className={input} />
          </label>
          <SubmitButton variant="secondary">
            <Save aria-hidden />
            {t("common.save")}
          </SubmitButton>
        </ActionForm>
      </Card>

      <Card title={t("settings.staff")} className="md:col-span-2">
        <p className="mb-3 text-sm text-slate-500">{t("settings.staffNote")}</p>
        <ul className="flex flex-col divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {profiles.data.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="font-medium">{p.full_name || p.email}</span>
              {p.full_name && <span className="text-slate-500">{p.email}</span>}
              {p.id === staff.id && <Badge>{t("settings.you")}</Badge>}
              <ActionForm action={setRole} className="ms-auto flex items-center gap-2">
                <input type="hidden" name="id" value={p.id} />
                <select name="role" defaultValue={p.role} className={input}>
                  <option value="teacher">{t("settings.role.teacher")}</option>
                  <option value="admin">{t("settings.role.admin")}</option>
                </select>
                <SubmitButton variant="secondary">
                  <Save aria-hidden />
                  {t("common.save")}
                </SubmitButton>
              </ActionForm>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

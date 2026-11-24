import { Suspense } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUp, CalendarClock, Inbox, Plus, Save, Sun, SunDim, Trash2, X } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { getSeasons, getSettings } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty, PageHeader, btn, input, label } from "@/components/ui";
import { pendingCount } from "@/lib/uni-plan-submission";
import { DateInput } from "@/components/date-time-inputs";
import {
  createSeason,
  deleteSeason,
  moveSeason,
  renameSeason,
  setActiveSeason,
  setHolidayMode,
  setUniPlansExpectedFrom,
} from "./actions";
import { ListSkeleton } from "@/components/skeleton";
import { ThemePicker } from "@/components/theme-picker";
import { HolidayPeriodsSection } from "./holiday-periods";
import { LocationsSection } from "./locations";

export const generateMetadata = pageTitle("settings.title");

export default async function SettingsPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("settings.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
        <Settings />
      </Suspense>
      <p className="mt-6 text-sm text-mute">
        {t("settings.version")} {process.env.APP_VERSION}
      </p>
    </>
  );
}

async function Settings() {
  const [{ supabase, staff }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const { t, f } = i18n;
  const isAdmin = staff.role === "admin";
  const appearance = (
    <Card title={t("settings.appearance")}>
      <p className="mb-3 text-sm text-mute">{t("settings.appearanceNote")}</p>
      <ThemePicker />
    </Card>
  );
  const [settings, seasons, pending] = await Promise.all([
    getSettings(supabase),
    getSeasons(supabase),
    pendingCount(supabase),
  ]);
  // Submissions are reviewed on each student's page; the whole list stays reachable from here.
  const submissionList = (
    <Card title={t("settings.submissions")}>
      <p className="mb-3 text-sm text-mute">{t("settings.submissionsNote")}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/submissions" className={btn.secondary}>
          <Inbox aria-hidden />
          {t("settings.openSubmissions")}
          <ArrowRight className="rtl:rotate-180" aria-hidden />
        </Link>
        {pending > 0 ? (
          <Badge tone="amber">{t("nav.pendingSubmissions", { count: pending })}</Badge>
        ) : (
          <span className="text-sm text-mute">{t("submissions.none")}</span>
        )}
      </div>
    </Card>
  );

  const expectedFrom = settings.uni_plans_expected_from;

  if (!isAdmin) {
    return (
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-mute">{t("settings.activeSeason")}</dt>
            <dd>{settings.active_season?.name ?? t("common.none")}</dd>
            <dt className="text-mute">{t("settings.holidayMode")}</dt>
            <dd>{settings.holiday_mode ? t("settings.on") : t("settings.off")}</dd>
            <dt className="text-mute">{t("settings.uniPlansExpectedFrom")}</dt>
            <dd>{expectedFrom ? f.isoDate(expectedFrom) : t("settings.notSet")}</dd>
          </dl>
          <p className="mt-4 text-sm text-mute">{t("settings.adminOnly")}</p>
        </Card>
        <Card title={t("settings.seasons")}>
          {seasons.length === 0 ? (
            <Empty>{t("settings.noSeasons")}</Empty>
          ) : (
            <ol className="flex flex-col divide-y divide-line text-sm">
              {seasons.map((s) => (
                <li key={s.id} className="flex items-center gap-2 py-1.5">
                  <span className="font-medium">{s.name}</span>
                  {s.id === settings.active_season_id && <Badge tone="blue">{t("settings.active")}</Badge>}
                </li>
              ))}
            </ol>
          )}
        </Card>
        {appearance}
        {submissionList}
        <HolidayPeriodsSection supabase={supabase} isAdmin={false} i18n={i18n} className="md:col-span-2" />
        <LocationsSection supabase={supabase} isAdmin={false} t={t} className="md:col-span-2" />
      </div>
    );
  }

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card title={t("settings.holidayMode")}>
        <p className="mb-3 text-sm text-mute">{t("settings.holidayNote")}</p>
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
        <p className="mb-3 text-sm text-mute">{t("settings.activeSeasonNote")}</p>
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

      <Card title={t("settings.uniPlansExpectedFrom")}>
        <p className="mb-3 text-sm text-mute">{t("settings.uniPlansExpectedFromNote")}</p>
        <div className="flex flex-wrap items-end gap-3">
          {/* Keyed by the saved date, so the field shows it again after a save or a clear. */}
          <ActionForm key={expectedFrom ?? ""} action={setUniPlansExpectedFrom} className="flex flex-wrap items-end gap-3">
            <DateInput
              name="date"
              required
              defaultValue={expectedFrom ?? ""}
              aria-label={t("settings.uniPlansExpectedFrom")}
              className={input}
            />
            <SubmitButton variant="secondary">
              <Save aria-hidden />
              {t("settings.save")}
            </SubmitButton>
          </ActionForm>
          {expectedFrom ? (
            <ActionForm action={setUniPlansExpectedFrom}>
              <input type="hidden" name="date" value="" />
              <SubmitButton variant="ghost">
                <X aria-hidden />
                {t("settings.clearDate")}
              </SubmitButton>
            </ActionForm>
          ) : (
            <span className="inline-flex items-center gap-1 self-center text-sm text-mute">
              <CalendarClock className="size-4" aria-hidden />
              {t("settings.notSet")}
            </span>
          )}
        </div>
      </Card>

      <Card title={t("settings.seasons")}>
        <p className="mb-3 text-sm text-mute">{t("settings.seasonsNote")}</p>
        {seasons.length === 0 ? (
          <Empty>{t("settings.noSeasons")}</Empty>
        ) : (
          <ul className="mb-4 flex flex-col divide-y divide-line text-sm">
            {seasons.map((s, i) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2 py-1.5">
                {/* Keyed by name so a rename elsewhere resets the field. */}
                <ActionForm key={s.name} action={renameSeason} className="flex min-w-0 items-center gap-1">
                  <input type="hidden" name="id" value={s.id} />
                  <input
                    name="name"
                    required
                    defaultValue={s.name}
                    aria-label={t("settings.seasonName")}
                    className={`${input} w-40 min-w-0 font-medium`}
                  />
                  <SubmitButton variant="ghostIcon" title={t("common.save")}>
                    <Save aria-hidden />
                  </SubmitButton>
                </ActionForm>
                {s.id === settings.active_season_id && <Badge tone="blue">{t("settings.active")}</Badge>}
                <ActionForm action={moveSeason} className="ms-auto flex items-center">
                  <input type="hidden" name="id" value={s.id} />
                  <SubmitButton name="direction" value="up" variant="ghostIcon" title={t("settings.moveSeasonUp")} disabled={i === 0}>
                    <ArrowUp aria-hidden />
                  </SubmitButton>
                  <SubmitButton
                    name="direction"
                    value="down"
                    variant="ghostIcon"
                    title={t("settings.moveSeasonDown")}
                    disabled={i === seasons.length - 1}
                  >
                    <ArrowDown aria-hidden />
                  </SubmitButton>
                </ActionForm>
                <ActionForm action={deleteSeason} confirm={t("settings.deleteSeasonConfirm", { name: s.name })}>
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

      {appearance}

      {submissionList}

      <HolidayPeriodsSection supabase={supabase} isAdmin i18n={i18n} className="md:col-span-2" />

      <LocationsSection supabase={supabase} isAdmin t={t} className="md:col-span-2" />
    </div>
  );
}

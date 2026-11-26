import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import type { I18n } from "@/lib/i18n/core";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { Card, PageHeader } from "@/components/ui";
import { ListSkeleton } from "@/components/skeleton";
import { ThemePicker } from "@/components/theme-picker";
import { settingsSections } from "@/modules/registry";

export const generateMetadata = pageTitle("settings.title");

/**
 * Settings: the Core's settings (none yet), then one section per Module, in registry order. Each
 * Module's section decides what staff read and admins change; this page knows no Module. The page
 * checks access itself, before any Module's section renders.
 */
export default async function SettingsPage() {
  const i18n = await getI18n();
  const { t } = i18n;
  return (
    <>
      <PageHeader title={t("settings.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
        <Settings i18n={i18n} />
      </Suspense>
      <p className="mt-6 text-sm text-mute">
        {t("settings.version")} {process.env.APP_VERSION}
      </p>
    </>
  );
}

async function Settings({ i18n }: { i18n: I18n }) {
  const { supabase, staff } = await requireStaff();
  const { t } = i18n;
  return (
    <div className="flex flex-col gap-8">
      {settingsSections.map(({ module, Section }) => (
        <section key={module.id} aria-labelledby={`settings-${module.id}`}>
          <h2 id={`settings-${module.id}`} className="mb-3 flex items-center gap-2 text-lg font-bold [&_svg]:size-5">
            <span aria-hidden className="inline-flex">
              {module.icon}
            </span>
            {t(module.name)}
          </h2>
          <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
            <Section supabase={supabase} i18n={i18n} viewer={staff} />
          </Suspense>
        </section>
      ))}
      {/* A preference of this device, not of the facility. */}
      <Card title={t("settings.appearance")} className="md:max-w-[calc(50%-0.75rem)]">
        <p className="mb-3 text-sm text-mute">{t("settings.appearanceNote")}</p>
        <ThemePicker />
      </Card>
    </div>
  );
}

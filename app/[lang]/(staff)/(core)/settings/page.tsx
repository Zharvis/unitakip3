import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { Card, PageHeader } from "@/components/ui";
import { ListSkeleton } from "@/components/skeleton";
import { ThemePicker } from "@/components/theme-picker";
import { settingsSections } from "@/modules/registry";

export const generateMetadata = pageTitle("settings.title");

/**
 * Settings: the Core's settings (none yet), then one section per Module, in registry order. Each
 * Module's section decides what staff read and admins change; this page knows no Module.
 */
export default async function SettingsPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("settings.title")} />
      <div className="flex flex-col gap-8">
        {settingsSections.map(({ module, Section }) => (
          <section key={module.id} aria-labelledby={`settings-${module.id}`}>
            <h2 id={`settings-${module.id}`} className="mb-3 flex items-center gap-2 text-lg font-bold [&_svg]:size-5">
              {module.icon}
              {t(module.name)}
            </h2>
            <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
              <ModuleSettings Section={Section} />
            </Suspense>
          </section>
        ))}
        {/* A preference of this device, not of the facility. */}
        <Card title={t("settings.appearance")} className="md:max-w-[calc(50%-0.75rem)]">
          <p className="mb-3 text-sm text-mute">{t("settings.appearanceNote")}</p>
          <ThemePicker />
        </Card>
      </div>
      <p className="mt-6 text-sm text-mute">
        {t("settings.version")} {process.env.APP_VERSION}
      </p>
    </>
  );
}

async function ModuleSettings({ Section }: { Section: (typeof settingsSections)[number]["Section"] }) {
  const [{ supabase, staff }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  return <Section supabase={supabase} i18n={i18n} viewer={staff} />;
}

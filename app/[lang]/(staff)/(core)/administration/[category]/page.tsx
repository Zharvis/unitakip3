import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ListSkeleton } from "@/components/skeleton";
import { SettingsEditorScope } from "@/components/settings-editor";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { settingsSections } from "@/modules/registry";

export const generateMetadata = pageTitle("administration.title");

type Props = PageProps<"/[lang]/administration/[category]">;

/**
 * A Module's category of Administration (`/administration/<module id>`): the Module's section is the whole
 * page, read-only for staff and editable for admins; this page knows no Module. It checks access
 * itself, before the section renders. An id that names no Module with settings is a 404.
 */
export default async function ModuleSettingsPage({ params }: Props) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
      <Category params={params} />
    </Suspense>
  );
}

async function Category({ params }: Pick<Props, "params">) {
  const { category } = await params;
  const entry = settingsSections.find(({ module }) => module.id === category);
  if (!entry) notFound();
  const [{ supabase, staff }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const { module, Section } = entry;
  return (
    <SettingsEditorScope>
      <PageHeader title={i18n.t(module.name)} />
      <Section supabase={supabase} i18n={i18n} viewer={staff} />
    </SettingsEditorScope>
  );
}

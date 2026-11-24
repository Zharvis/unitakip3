import { requireStudent } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui";
import { HomeTiles } from "../../../home-tiles";

export const generateMetadata = pageTitle("nav.home");

/** A Student account's Home: where they land. One tile per Module, built from the registry. */
export default async function StudentHomePage() {
  const i18n = await getI18n();
  return (
    <>
      <PageHeader title={i18n.t("nav.home")} />
      <HomeTiles shell="student" i18n={i18n} session={session} />
    </>
  );
}

async function session() {
  const { supabase, user } = await requireStudent();
  return { supabase, viewer: user };
}

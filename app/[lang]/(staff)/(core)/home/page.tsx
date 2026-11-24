import { requireStaff } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui";
import { HomeTiles } from "../../../home-tiles";

export const generateMetadata = pageTitle("nav.home");

/** Staff Home: where staff and admins land. One tile per Module, built from the registry. */
export default async function HomePage() {
  const i18n = await getI18n();
  return (
    <>
      <PageHeader title={i18n.t("nav.home")} />
      <HomeTiles shell="staff" i18n={i18n} session={session} />
    </>
  );
}

async function session() {
  const { supabase, staff } = await requireStaff();
  return { supabase, viewer: staff };
}

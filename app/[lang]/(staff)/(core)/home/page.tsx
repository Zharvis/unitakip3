import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import type { I18n } from "@/lib/i18n/core";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui";
import { HomeTileFrames, HomeTiles } from "../../../home-tiles";

export const generateMetadata = pageTitle("nav.home");

/**
 * Staff Home: where staff and admins land. One tile per Module, built from the registry. The page checks
 * access itself, before any Module's tile renders; the tile frames prerender meanwhile.
 */
export default async function HomePage() {
  const i18n = await getI18n();
  return (
    <>
      <PageHeader title={i18n.t("nav.home")} />
      <Suspense fallback={<HomeTileFrames shell="staff" i18n={i18n} />}>
        <StaffHome i18n={i18n} />
      </Suspense>
    </>
  );
}

async function StaffHome({ i18n }: { i18n: I18n }) {
  const { supabase, staff } = await requireStaff();
  return <HomeTiles shell="staff" i18n={i18n} session={{ supabase, viewer: staff }} />;
}

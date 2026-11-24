import { Suspense } from "react";
import { requireStudent } from "@/lib/auth";
import type { I18n } from "@/lib/i18n/core";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui";
import { HomeTileFrames, HomeTiles } from "../../../home-tiles";

export const generateMetadata = pageTitle("nav.home");

/**
 * A Student account's Home: where they land. One tile per Module, built from the registry. The page checks
 * access itself, before any Module's tile renders; the tile frames prerender meanwhile.
 */
export default async function StudentHomePage() {
  const i18n = await getI18n();
  return (
    <>
      <PageHeader title={i18n.t("nav.home")} />
      <Suspense fallback={<HomeTileFrames shell="student" i18n={i18n} />}>
        <StudentHome i18n={i18n} />
      </Suspense>
    </>
  );
}

async function StudentHome({ i18n }: { i18n: I18n }) {
  const { supabase, user } = await requireStudent();
  return <HomeTiles shell="student" i18n={i18n} session={{ supabase, viewer: user }} />;
}

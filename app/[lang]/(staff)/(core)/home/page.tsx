import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import type { I18n } from "@/lib/i18n/core";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import type { StaffHomeContext, StaffHomePart } from "@/lib/staff-home";
import { PanelSlot } from "@/components/panel-slot";
import { ListSkeleton } from "@/components/skeleton";
import { PageHeader } from "@/components/ui";
import { HomeActions } from "./home-actions";
import { staffHomeParts } from "@/modules/registry";

export const generateMetadata = pageTitle("nav.home");

/**
 * Staff Home, where staff land (ADR 0012, ADR 0016): one overview page, no Module named and no
 * tiles. The parts come from the Core and the Modules through the registry, stacked in order. The
 * page checks access itself before any part loads; each part then loads in a boundary of its own
 * (a failing or slow part never blanks Home), and renders nothing when it has nothing to show.
 */
export default async function StaffHomePage() {
  const i18n = await getI18n();
  return (
    <>
      <PageHeader title={i18n.t("nav.home")} />
      <HomeActions />
      <Suspense fallback={<ListSkeleton label={i18n.t("common.loading")} />}>
        <StaffHome i18n={i18n} />
      </Suspense>
    </>
  );
}

async function StaffHome({ i18n }: { i18n: I18n }) {
  const { supabase, staff } = await requireStaff();
  const ctx: StaffHomeContext = { supabase, i18n, viewer: staff, now: new Date() };
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {staffHomeParts.map((part) => (
        <PanelSlot key={part.id} loading={i18n.t("common.loading")} failed={i18n.t("staffHome.partFailed")}>
          <HomePart part={part} ctx={ctx} />
        </PanelSlot>
      ))}
    </div>
  );
}

async function HomePart({ part, ctx }: { part: StaffHomePart; ctx: StaffHomeContext }) {
  return (await part.load(ctx))?.view ?? null;
}

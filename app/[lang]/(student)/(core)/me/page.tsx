import { Suspense } from "react";
import { requireStudent } from "@/lib/auth";
import type { I18n } from "@/lib/i18n/core";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import type { StudentHomeContext, StudentHomePart } from "@/lib/student-home";
import { PanelSlot } from "@/components/panel-slot";
import { ListSkeleton } from "@/components/skeleton";
import { PageHeader } from "@/components/ui";
import { studentHomeParts } from "@/modules/registry";

export const generateMetadata = pageTitle("nav.home");

/**
 * A Student account's Home, where it lands (ADR 0012): one page of its own data, no Module named.
 * The parts come from the Modules through the registry: the main column's, then the side column's,
 * which sits next to the main one on wide screens. The page checks access itself before any part
 * loads; each part then loads in a boundary of its own, and renders nothing when it has nothing
 * to show.
 */
export default async function StudentHomePage() {
  const i18n = await getI18n();
  return (
    <>
      <PageHeader title={i18n.t("nav.home")} />
      <Suspense fallback={<ListSkeleton label={i18n.t("common.loading")} />}>
        <StudentHome i18n={i18n} />
      </Suspense>
    </>
  );
}

async function StudentHome({ i18n }: { i18n: I18n }) {
  const { supabase, user, studentId } = await requireStudent();
  const ctx: StudentHomeContext = { supabase, i18n, viewer: user, studentId, now: new Date() };
  const column = (which: StudentHomePart["column"]) =>
    studentHomeParts
      .filter((p) => p.column === which)
      .map((part) => (
        <PanelSlot key={part.id} loading={i18n.t("common.loading")} failed={i18n.t("studentHome.partFailed")}>
          <HomePart part={part} ctx={ctx} />
        </PanelSlot>
      ));
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">{column("main")}</div>
      <div className="flex min-w-0 flex-col gap-4">{column("side")}</div>
    </div>
  );
}

async function HomePart({ part, ctx }: { part: StudentHomePart; ctx: StudentHomeContext }) {
  return (await part.load(ctx))?.view ?? null;
}

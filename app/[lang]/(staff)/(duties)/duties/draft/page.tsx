import Link from "next/link";
import { Suspense } from "react";
import { Archive, ArrowLeft, Copy, Plus } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DetailSkeleton, ListSkeleton } from "@/components/skeleton";
import { Card, Empty, PageHeader, backLink, btn } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/groups";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { withStudents } from "@/modules/duties/plans-model";
import * as cycles from "@/lib/cycles-server";
import { localDayKey } from "@/lib/time";
import { startDraft } from "../actions";
import { DraftEditor } from "./draft-editor";
import { PlannedSection } from "./planned-section";

export const generateMetadata = pageTitle("duties.draft.title");

/**
 * Shared matrix-first draft Duty plan editor (`/duties/draft`, Spec #147, Ticket #152).
 * Any Staff member edits the optional title and assigns/clears active Students directly in the
 * Round Matrix's Draft column with immediate atomic save, live Coverage & Fairness views, and
 * draft preview before discarding, scheduling or publishing atomically. Below it, the
 * Scheduled publishing section lists the Scheduled plans (ADR 0018).
 */
export default async function DraftDutyPlanPage() {
  const { t } = await getI18n();
  return (
    <>
      <div className="mb-3 print:hidden">
        <Link href="/duties" className={backLink}>
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t("duties.draft.back")}
        </Link>
      </div>
      <div className="print:hidden">
        <PageHeader title={t("duties.draft.title")}>
          {/* On a phone the Archive is in the navigation: the draft's matrix comes first. */}
          <Link href="/duties/archive" className={`${btn.secondary} max-md:hidden`}>
            <Archive aria-hidden />
            {t("duties.draft.browseArchive")}
          </Link>
        </PageHeader>
      </div>
      <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
        <DraftSection />
      </Suspense>
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={2} />}>
        <PlannedSection />
      </Suspense>
    </>
  );
}

async function DraftSection() {
  const [{ supabase }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const [workspace, plannedDetails, allTypes, groups, cycleList] = await Promise.all([
    plans.draftWorkspace(supabase),
    plans.plannedRoundDetails(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
    cycles.list(supabase),
  ]);

  if (!workspace) {
    const active = await plans.activePlanMeta(supabase);
    return (
      <Card>
        <Empty>{t("duties.draft.noOpenDraft")}</Empty>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <ActionForm action={startDraft}>
            <SubmitButton variant="primary">
              <Plus aria-hidden />
              {t("duties.active.startNewRound")}
            </SubmitButton>
          </ActionForm>
          {active && (
            <ActionForm action={startDraft}>
              <input type="hidden" name="copyFromPlanId" value={active.id} />
              <SubmitButton variant="secondary">
                <Copy aria-hidden />
                {t("duties.active.copyActive")}
              </SubmitButton>
            </ActionForm>
          )}
        </div>
      </Card>
    );
  }

  const { draft, rounds, students } = workspace;
  const today = localDayKey(new Date());
  return (
    <DraftEditor
      draft={draft.plan}
      draftAssignments={draft.assignments}
      rounds={rounds}
      planned={plannedDetails.planned}
      upcomingCycles={cycleList.filter((c) => c.firstDay > today)}
      dutyTypes={allTypes}
      students={withStudents(students, plannedDetails.students)}
      groups={groups}
    />
  );
}

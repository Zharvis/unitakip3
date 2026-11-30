import Link from "next/link";
import { Suspense } from "react";
import { Archive, ArrowLeft, Copy, Plus } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DetailSkeleton } from "@/components/skeleton";
import { Card, Empty, PageHeader, backLink, btn } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { startDraft } from "../actions";
import { DraftEditor } from "./draft-editor";

export const generateMetadata = pageTitle("duties.draft.title");

/**
 * Shared matrix-first draft Duty plan editor (`/duties/draft`, Spec #147, Ticket #152).
 * Any Staff member edits the optional title and assigns/clears active Students directly in the
 * Round Matrix's Draft column with immediate atomic save, live Coverage & Fairness views, and
 * Current Round preview before discarding or publishing atomically.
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
          <Link href="/duties/archive" className={btn.secondary}>
            <Archive aria-hidden />
            {t("duties.draft.browseArchive")}
          </Link>
        </PageHeader>
      </div>
      <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
        <DraftSection />
      </Suspense>
    </>
  );
}

async function DraftSection() {
  const [{ supabase }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const [draft, allTypes, groups] = await Promise.all([
    plans.draftPlan(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
  ]);

  if (!draft) {
    const active = await plans.activePlan(supabase);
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
              <input type="hidden" name="copyFromPlanId" value={active.plan.id} />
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

  const draftStudentIds = draft.assignments.map((a) => a.studentId);
  const published = await plans.publishedRounds(supabase, { extraStudentIds: draftStudentIds });
  // When zero published rounds exist yet on a brand-new facility, publishedRounds() returns
  // `{ rounds: [], students: [] }`; fall back to planStudents() so active Students still populate
  // the editable Draft column.
  const students =
    published.rounds.length > 0
      ? published.students
      : await plans.planStudents(supabase, draftStudentIds);
  const activeTypes = catalog.activeDutyTypes(allTypes);

  return (
    <DraftEditor
      draft={draft.plan}
      draftAssignments={draft.assignments}
      rounds={published.rounds}
      dutyTypes={activeTypes}
      allDutyTypes={allTypes}
      students={students}
      groups={groups}
    />
  );
}

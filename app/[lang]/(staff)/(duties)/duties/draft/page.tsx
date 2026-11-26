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
 * Shared draft Duty plan editor (`/duties/draft`). Any Staff member edits the optional title and
 * adds or removes active Students on active Duty types with immediate save, then discards or
 * publishes atomically.
 */
export default async function DraftDutyPlanPage() {
  const { t } = await getI18n();
  return (
    <>
      <div className="mb-3">
        <Link href="/duties" className={backLink}>
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t("duties.draft.back")}
        </Link>
      </div>
      <PageHeader title={t("duties.draft.title")}>
        <Link href="/duties/archive" className={btn.secondary}>
          <Archive aria-hidden />
          {t("duties.draft.browseArchive")}
        </Link>
      </PageHeader>
      <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
        <DraftSection />
      </Suspense>
    </>
  );
}

async function DraftSection() {
  const [{ supabase }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const [draft, active, allTypes, groups] = await Promise.all([
    plans.draftPlan(supabase),
    plans.activePlan(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
  ]);

  if (!draft) {
    return (
      <Card>
        <Empty>{t("duties.draft.noOpenDraft")}</Empty>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {active && (
            <ActionForm action={startDraft}>
              <input type="hidden" name="copyFromPlanId" value={active.plan.id} />
              <SubmitButton>
                <Copy aria-hidden />
                {t("duties.active.copyActive")}
              </SubmitButton>
            </ActionForm>
          )}
          <ActionForm action={startDraft}>
            <SubmitButton variant={active ? "secondary" : "primary"}>
              <Plus aria-hidden />
              {t("duties.active.startEmpty")}
            </SubmitButton>
          </ActionForm>
        </div>
      </Card>
    );
  }

  const activeTypes = catalog.activeDutyTypes(allTypes);
  const extraStudentIds = [
    ...draft.assignments.map((a) => a.studentId),
    ...(active ? active.assignments.map((a) => a.studentId) : []),
  ];
  const students = await plans.planStudents(supabase, extraStudentIds);

  return (
    <DraftEditor
      draft={draft.plan}
      draftAssignments={draft.assignments}
      activeAssignments={active?.assignments ?? []}
      dutyTypes={activeTypes}
      allDutyTypes={allTypes}
      students={students}
      groups={groups}
    />
  );
}

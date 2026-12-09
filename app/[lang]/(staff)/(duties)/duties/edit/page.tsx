import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { DetailSkeleton } from "@/components/skeleton";
import { PageHeader, backLink } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/groups";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { formatRoundTitle, planEditorDayTime } from "@/modules/duties/plans-model";
import { editActivePlanAction } from "../actions";
import { PlanEditor } from "../plan-editor/plan-editor";

export const generateMetadata = pageTitle("duties.planEdit.activeTitle");

/**
 * Edit the active Duty plan in place (`/duties/edit`, ADR 0014, Ticket #248): its title and
 * assignments in the plan editor, saved together after a confirmation popup that lists the changes
 * and the Students who will be notified. The publish time is locked and the shared draft is left
 * alone, so this works while a draft is open. 404 when no plan is active.
 */
export default async function EditActivePlanPage() {
  const { t } = await getI18n();
  return (
    <>
      <div className="mb-3">
        <Link href="/duties" className={backLink}>
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t("duties.active.title")}
        </Link>
      </div>
      <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
        <EditActivePlanSection />
      </Suspense>
    </>
  );
}

async function EditActivePlanSection() {
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const [{ rounds, students }, dutyTypes, groups] = await Promise.all([
    plans.publishedRounds(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
  ]);
  const active = rounds.find((r) => r.plan.status === "active");
  if (!active?.plan.publishedAt) notFound();
  const { plan, assignments } = active;
  const publishedAt = plan.publishedAt!;

  return (
    <>
      <PageHeader title={t("duties.planEdit.activeTitle")} />
      <p className="-mt-2 mb-1 text-sm font-medium text-ink">
        {formatRoundTitle(plan, active.roundNumber, f.date, f.number)}
      </p>
      <p className="mb-4 max-w-prose text-sm text-mute">{t("duties.planEdit.activeIntro")}</p>
      <PlanEditor
        // The earlier rounds are history; the active one is the editable column.
        rounds={rounds.filter((r) => r.plan.id !== plan.id)}
        dutyTypes={dutyTypes}
        students={students}
        groups={groups}
        initial={{ title: plan.title ?? "", ...planEditorDayTime(publishedAt), assignments: [...assignments] }}
        columnLabel={t("duties.planEdit.column")}
        saveLabel={t("duties.planEdit.review")}
        cancelHref="/duties"
        onSave={editActivePlanAction.bind(null, plan.id, plan.updatedAt)}
        edit={{ original: { title: plan.title, publishedAt, assignments }, isActivePlan: true }}
      />
    </>
  );
}

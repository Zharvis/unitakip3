import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { DetailSkeleton } from "@/components/skeleton";
import { PageHeader, backLink } from "@/components/ui";
import { parsePublicId } from "@/lib/action";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/groups";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { planEditorDayTime, planHref, withStudents } from "@/modules/duties/plans-model";
import { editPlannedRoundAction } from "../../../actions";
import { PlanEditor } from "../../../plan-editor/plan-editor";

export const generateMetadata = pageTitle("duties.planEdit.title");

type Props = PageProps<"/[lang]/duties/draft/[id]/edit">;

/**
 * Edit a Scheduled plan (`/duties/draft/[id]/edit`, ADR 0018): its title, publish time and assignments in
 * the plan editor, saved together after a confirmation popup that lists the changes. Nobody is
 * notified. An archived plan's id redirects to its editor in the Archive; 404 for malformed,
 * unknown, draft or active plan ids.
 */
export default async function EditPlannedPlanPage({ params }: Props) {
  const { t } = await getI18n();
  // `params` is runtime data: read it only inside the Suspense boundary (Cache Components).
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <EditPlannedPlanSection params={params} />
    </Suspense>
  );
}

async function EditPlannedPlanSection({ params }: Pick<Props, "params">) {
  const publicId = parsePublicId((await params).id);
  if (publicId === null) notFound();

  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const [planned, { rounds, students }, dutyTypes, groups] = await Promise.all([
    plans.plannedRoundByPublicId(supabase, publicId),
    plans.publishedRounds(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
  ]);
  if (!planned) {
    const archived = await plans.archivedPlanByPublicId(supabase, publicId);
    if (!archived) notFound();
    redirect(`${planHref(archived.plan)}/edit`);
  }
  const { plan, assignments } = planned;
  const publishedAt = plan.publishedAt!;
  return (
    <>
      <div className="mb-3">
        <Link href={planHref(plan)} className={backLink}>
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {plan.title ?? t("duties.planned.label", { time: f.dateTime(publishedAt) })}
        </Link>
      </div>
      <PageHeader title={t("duties.planEdit.title")} />
      <PlanEditor
        rounds={rounds}
        dutyTypes={dutyTypes}
        students={withStudents(students, planned.students)}
        groups={groups}
        initial={{ title: plan.title ?? "", ...planEditorDayTime(publishedAt), assignments }}
        columnLabel={t("duties.planned.column")}
        saveLabel={t("duties.planEdit.review")}
        cancelHref={planHref(plan)}
        onSave={editPlannedRoundAction.bind(null, plan.id, plan.updatedAt, publishedAt)}
        edit={{ original: { title: plan.title, publishedAt, assignments }, isActivePlan: false, isPlanned: true }}
      />
    </>
  );
}

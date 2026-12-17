import Link from "next/link";
import { notFound } from "next/navigation";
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
import { formatRoundTitle, planEditorDayTime, withStudents } from "@/modules/duties/plans-model";
import { editArchivedPlanAction, editPlannedRoundAction } from "../../actions";
import { PlanEditor } from "../../plan-editor/plan-editor";

export const generateMetadata = pageTitle("duties.planEdit.title");

type Props = PageProps<"/[lang]/duties/[id]/edit">;

/**
 * Edit an archived Duty plan (`/duties/[id]/edit`, ADR 0014, Ticket #247): its title, publish time
 * and assignments in the plan editor, saved together after a confirmation popup that lists the
 * changes. Nobody is notified. 404 for malformed, unknown, draft or active plan ids.
 */
export default async function EditArchivedPlanPage({ params }: Props) {
  const { t } = await getI18n();
  // `params` is runtime data: read it only inside the Suspense boundary (Cache Components).
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <EditArchivedPlanSection params={params} />
    </Suspense>
  );
}

async function EditArchivedPlanSection({ params }: Pick<Props, "params">) {
  const publicId = parsePublicId((await params).id);
  if (publicId === null) notFound();

  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const [archived, { rounds, students }, dutyTypes, groups] = await Promise.all([
    plans.archivedPlanByPublicId(supabase, publicId),
    plans.publishedRounds(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
  ]);
  if (!archived?.plan.publishedAt) {
    const planned = await plans.plannedRoundByPublicId(supabase, publicId);
    if (!planned) notFound();
    const { plan, assignments } = planned;
    const publishedAt = plan.publishedAt!;
    return (
      <>
        <div className="mb-3">
          <Link href={`/duties/${plan.publicId}`} className={backLink}>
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
          cancelHref={`/duties/${plan.publicId}`}
          onSave={editPlannedRoundAction.bind(null, plan.id, plan.updatedAt, publishedAt)}
          edit={{ original: { title: plan.title, publishedAt, assignments }, isActivePlan: false, isPlanned: true }}
        />
      </>
    );
  }
  const { plan, assignments } = archived;
  const publishedAt = plan.publishedAt!;

  return (
    <>
      <div className="mb-3">
        <Link href={`/duties/${plan.publicId}`} className={backLink}>
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t("duties.archive.detailTitle")}
        </Link>
      </div>
      <PageHeader title={t("duties.planEdit.title")} />
      <p className="-mt-2 mb-1 text-sm font-medium text-ink">
        {formatRoundTitle(plan, archived.roundNumber, f.date, f.number)}
      </p>
      <p className="mb-4 max-w-prose text-sm text-mute">{t("duties.planEdit.intro")}</p>
      <PlanEditor
        // The other rounds are history; this one is the editable column.
        rounds={rounds.filter((r) => r.plan.id !== plan.id)}
        dutyTypes={dutyTypes}
        students={students}
        groups={groups}
        initial={{ title: plan.title ?? "", ...planEditorDayTime(publishedAt), assignments }}
        columnLabel={t("duties.planEdit.column")}
        saveLabel={t("duties.planEdit.review")}
        cancelHref={`/duties/${plan.publicId}`}
        onSave={editArchivedPlanAction.bind(null, plan.id, plan.updatedAt, publishedAt)}
        edit={{ original: { title: plan.title, publishedAt, assignments }, isActivePlan: false }}
      />
    </>
  );
}

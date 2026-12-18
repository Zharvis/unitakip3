import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Copy, FileEdit, Pencil } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DetailSkeleton } from "@/components/skeleton";
import { Badge, Card, PageHeader, backLink, btn } from "@/components/ui";
import { parsePublicId } from "@/lib/action";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/groups";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { formatRoundTitle } from "@/modules/duties/plans-model";
import { startDraft } from "../actions";
import { ArchivedPlanView } from "./archived-plan-view";
import { DeletePlanButton } from "./delete-plan-button";
import { PlannedRoundActions } from "./planned-round-actions";

export const generateMetadata = pageTitle("duties.archive.detailTitle");

type Props = PageProps<"/[lang]/duties/[id]">;

/**
 * Archived or Planned Duty plan detail (`/duties/[id]`). An archived round can be copied to a new
 * draft, edited or deleted (ADR 0014); a Planned round edited, published now, put back into the
 * draft or deleted (ADR 0018). Returns 404 for malformed, unknown, draft, or active plan IDs, so the
 * active plan never offers Edit or Delete.
 */
export default async function DutyPlanDetailPage({ params }: Props) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <PlanSection params={params} />
    </Suspense>
  );
}

function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <div className="mb-3">
      <Link href={href} className={backLink}>
        <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
        {label}
      </Link>
    </div>
  );
}

async function PlanSection({ params }: Pick<Props, "params">) {
  const publicId = parsePublicId((await params).id);
  if (publicId === null) notFound();

  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const [archived, draftOpen, allTypes, groups] = await Promise.all([
    plans.archivedPlanByPublicId(supabase, publicId),
    plans.hasOpenDraft(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
  ]);
  if (!archived) {
    const planned = await plans.plannedRoundByPublicId(supabase, publicId);
    if (!planned) notFound();
    return <PlannedRoundSection planned={planned} draftOpen={draftOpen} dutyTypes={allTypes} groups={groups} />;
  }

  const planTitle = formatRoundTitle(archived.plan, archived.roundNumber, f.date, f.number);

  return (
    <div className="flex flex-col gap-4">
      <BackLink href="/duties/archive" label={t("duties.archive.back")} />
      <PageHeader title={planTitle}>
        <Badge tone="slate">{t("duties.badges.archived")}</Badge>
      </PageHeader>

      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            {archived.plan.publishedAt && (
              <p className="text-sm font-medium text-ink">
                {archived.plan.publishedByName
                  ? t("duties.active.publishedMeta", {
                      time: f.dateTime(archived.plan.publishedAt),
                      name: archived.plan.publishedByName,
                    })
                  : t("duties.active.publishedMetaNoAuthor", {
                      time: f.dateTime(archived.plan.publishedAt),
                    })}
              </p>
            )}
            <p className="mt-1 text-xs text-mute">{t("duties.archive.immutableNote")}</p>
            {draftOpen ? (
              <p className="mt-1 text-xs text-mute">{t("duties.archive.draftAlreadyOpen")}</p>
            ) : (
              <p className="mt-1 text-xs text-mute">{t("duties.archive.copyNote")}</p>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {draftOpen ? (
              <Link href="/duties/draft" className={btn.secondary}>
                <FileEdit aria-hidden />
                {t("duties.active.continueDraft")}
              </Link>
            ) : (
              <ActionForm action={startDraft}>
                <input type="hidden" name="copyFromPlanId" value={archived.plan.id} />
                <SubmitButton>
                  <Copy aria-hidden />
                  {t("duties.archive.copyToDraft")}
                </SubmitButton>
              </ActionForm>
            )}
            <Link href={`/duties/${archived.plan.publicId}/edit`} className={btn.secondary}>
              <Pencil aria-hidden />
              {t("duties.planEdit.open")}
            </Link>
            <DeletePlanButton
              planId={archived.plan.id}
              expectedUpdatedAt={archived.plan.updatedAt}
              roundTitle={planTitle}
            />
          </div>
        </div>
      </Card>

      <ArchivedPlanView
        dutyTypes={allTypes}
        assignments={archived.assignments}
        students={archived.students}
        groups={groups}
      />
    </div>
  );
}

async function PlannedRoundSection({
  planned,
  draftOpen,
  dutyTypes,
  groups,
}: {
  planned: NonNullable<Awaited<ReturnType<typeof plans.plannedRoundByPublicId>>>;
  draftOpen: boolean;
  dutyTypes: Awaited<ReturnType<typeof catalog.dutyTypes>>;
  groups: Awaited<ReturnType<typeof getGroups>>;
}) {
  const { t, f } = await getI18n();
  const { plan, assignments, students } = planned;
  const time = f.dateTime(plan.publishedAt!);
  const planTitle = plan.title ?? t("duties.planned.label", { time });

  return (
    <div className="flex flex-col gap-4">
      <BackLink href="/duties/draft#planned" label={t("duties.planned.back")} />
      <PageHeader title={planTitle}>
        <Badge tone="info">{t("duties.badges.planned")}</Badge>
      </PageHeader>

      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink">
              {plan.publishedByName
                ? t("duties.planned.meta", { time, name: plan.publishedByName })
                : t("duties.planned.metaNoAuthor", { time })}
            </p>
            <p className="mt-1 text-xs text-mute">{t("duties.planned.autoNote")}</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:max-w-md sm:justify-end">
            <Link href={`/duties/${plan.publicId}/edit`} className={btn.secondary}>
              <Pencil aria-hidden />
              {t("duties.planEdit.open")}
            </Link>
            <PlannedRoundActions
              planId={plan.id}
              expectedUpdatedAt={plan.updatedAt}
              roundTitle={planTitle}
              draftOpen={draftOpen}
            />
          </div>
        </div>
      </Card>

      <ArchivedPlanView dutyTypes={dutyTypes} assignments={assignments} students={students} groups={groups} />
    </div>
  );
}

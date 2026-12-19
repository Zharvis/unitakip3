import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Pencil } from "lucide-react";
import { DetailSkeleton } from "@/components/skeleton";
import { Badge, Card, PageHeader, backLink, btn } from "@/components/ui";
import { parsePublicId } from "@/lib/action";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/groups";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { planHref } from "@/modules/duties/plans-model";
import { ArchivedPlanView } from "../../[id]/archived-plan-view";
import { PlannedRoundActions } from "../../[id]/planned-round-actions";

export const generateMetadata = pageTitle("duties.archive.detailTitle");

type Props = PageProps<"/[lang]/duties/draft/[id]">;

/**
 * Scheduled plan detail (`/duties/draft/[id]`, under Taslak in the navigation): edited, published now, put back into the draft or deleted
 * (ADR 0018). An archived plan's id redirects to its page in the Archive (`/duties/archive/[id]`);
 * malformed, unknown, draft or active plan ids are 404.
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

  const { supabase } = await requireStaff();
  const [planned, draftOpen, allTypes, groups] = await Promise.all([
    plans.plannedRoundByPublicId(supabase, publicId),
    plans.hasOpenDraft(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
  ]);
  if (!planned) {
    // An archived plan opens in the Archive (older links and a Scheduled plan published since).
    const archived = await plans.archivedPlanByPublicId(supabase, publicId);
    if (!archived) notFound();
    redirect(planHref(archived.plan));
  }
  return <PlannedRoundSection planned={planned} draftOpen={draftOpen} dutyTypes={allTypes} groups={groups} />;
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
            <Link href={`${planHref(plan)}/edit`} className={btn.secondary}>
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

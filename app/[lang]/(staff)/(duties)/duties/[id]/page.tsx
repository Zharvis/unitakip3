import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Copy, FileEdit } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DetailSkeleton } from "@/components/skeleton";
import { Badge, Card, PageHeader, backLink, btn } from "@/components/ui";
import { parseId } from "@/lib/action";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { formatRoundTitle } from "@/modules/duties/spreadsheet-model";
import { startDraft } from "../actions";
import { ArchivedPlanView } from "./archived-plan-view";

export const generateMetadata = pageTitle("duties.archive.detailTitle");

type Props = PageProps<"/[lang]/duties/[id]">;

/**
 * Read-only immutable archived Duty plan detail (`/duties/[id]`). Returns 404 for malformed,
 * unknown, draft, or active plan IDs.
 */
export default async function ArchivedDutyPlanPage({ params }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <div className="mb-3">
        <Link href="/duties/archive" className={backLink}>
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t("duties.archive.back")}
        </Link>
      </div>
      <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
        <ArchivedPlanSection params={params} />
      </Suspense>
    </>
  );
}

async function ArchivedPlanSection({ params }: Pick<Props, "params">) {
  const id = parseId((await params).id);
  if (id === null) notFound();

  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const [archived, draft, allTypes, groups, roundNumbers] = await Promise.all([
    plans.archivedPlan(supabase, id),
    plans.draftPlan(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
    plans.publishedRoundNumbers(supabase),
  ]);
  if (!archived) notFound();

  const students = await plans.studentsByIds(
    supabase,
    archived.assignments.map((a) => a.studentId),
  );

  const roundNumber = roundNumbers.get(archived.plan.id) ?? null;
  const planTitle =
    roundNumber !== null
      ? formatRoundTitle(archived.plan, roundNumber, f.date, f.number)
      : (archived.plan.title ?? (archived.plan.publishedAt ? f.date(archived.plan.publishedAt) : ""));

  return (
    <div className="flex flex-col gap-4">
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
            {draft ? (
              <p className="mt-1 text-xs text-mute">{t("duties.archive.draftAlreadyOpen")}</p>
            ) : (
              <p className="mt-1 text-xs text-mute">{t("duties.archive.copyNote")}</p>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {draft ? (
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
          </div>
        </div>
      </Card>

      <ArchivedPlanView
        dutyTypes={allTypes}
        assignments={archived.assignments}
        students={students}
        groups={groups}
      />
    </div>
  );
}

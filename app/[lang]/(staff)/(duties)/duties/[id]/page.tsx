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

export const generateMetadata = pageTitle("duties.archive.detailTitle");

type Props = PageProps<"/[lang]/duties/[id]">;

/**
 * Archived Duty plan detail (`/duties/[id]`): copy to a new draft, edit or delete the round (ADR 0014).
 * Returns 404 for malformed, unknown, draft, or active plan IDs, so the active plan never offers
 * Edit or Delete.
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
  const publicId = parsePublicId((await params).id);
  if (publicId === null) notFound();

  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const [archived, draftOpen, allTypes, groups] = await Promise.all([
    plans.archivedPlanByPublicId(supabase, publicId),
    plans.hasOpenDraft(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
  ]);
  if (!archived) notFound();

  const planTitle = formatRoundTitle(archived.plan, archived.roundNumber, f.date, f.number);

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

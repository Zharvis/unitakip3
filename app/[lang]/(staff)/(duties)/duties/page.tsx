import Link from "next/link";
import { Suspense } from "react";
import { Copy, FileEdit, Plus, Settings } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ListSkeleton } from "@/components/skeleton";
import { Badge, Card, Empty, PageHeader, btn } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { startDraft } from "./actions";
import { ActivePlanView } from "./active-plan-view";

export const generateMetadata = pageTitle("duties.active.title");

/**
 * Staff Duties page (`/duties`): displays the current active standing Duty plan read-only in both
 * By Duty and By Student views, along with the shared draft status bar / New draft actions.
 */
export default async function DutiesPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("duties.active.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
        <ActivePlanSection />
      </Suspense>
    </>
  );
}

async function ActivePlanSection() {
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const [active, draft, allTypes, groups] = await Promise.all([
    plans.activePlan(supabase),
    plans.draftPlan(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
  ]);

  const activeTypes = catalog.activeDutyTypes(allTypes);
  const extraStudentIds = active ? active.assignments.map((a) => a.studentId) : [];
  const students = await plans.planStudents(supabase, extraStudentIds);

  const planTitle = active
    ? (active.plan.title ?? (active.plan.publishedAt ? f.date(active.plan.publishedAt) : ""))
    : null;

  return (
    <div className="flex flex-col gap-4">
      {/* Draft status banner or New draft actions */}
      {draft ? (
        <section className="rounded-[var(--radius-room)] bg-pine-soft p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="blue">{t("duties.badges.draft")}</Badge>
                <p className="text-sm font-bold text-pine">
                  {draft.plan.title
                    ? t("duties.active.draftOpenNamed", { title: draft.plan.title })
                    : t("duties.active.draftOpenTitle")}
                </p>
              </div>
              <p className="mt-1 text-xs text-ink/80">{t("duties.active.draftOpenNote")}</p>
            </div>
            <Link href="/duties/draft" className={`${btn.primary} shrink-0`}>
              <FileEdit aria-hidden />
              {t("duties.active.continueDraft")}
            </Link>
          </div>
        </section>
      ) : (
        <Card>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              {active ? (
                <>
                  <h2 className="text-base font-bold text-ink">{planTitle}</h2>
                  {active.plan.publishedAt && (
                    <p className="mt-0.5 text-xs text-mute">
                      {active.plan.publishedByName
                        ? t("duties.active.publishedMeta", {
                            time: f.dateTime(active.plan.publishedAt),
                            name: active.plan.publishedByName,
                          })
                        : t("duties.active.publishedMetaNoAuthor", {
                            time: f.dateTime(active.plan.publishedAt),
                          })}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm font-semibold text-ink">{t("duties.active.newDraft")}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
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
          </div>
        </Card>
      )}

      {/* When a draft banner is on top, show active plan metadata quietly inline without stacking a second heavy card */}
      {draft && active && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-1">
          <h2 className="text-base font-bold text-ink">{planTitle}</h2>
          {active.plan.publishedAt && (
            <p className="text-xs text-mute">
              {active.plan.publishedByName
                ? t("duties.active.publishedMeta", {
                    time: f.dateTime(active.plan.publishedAt),
                    name: active.plan.publishedByName,
                  })
                : t("duties.active.publishedMetaNoAuthor", {
                    time: f.dateTime(active.plan.publishedAt),
                  })}
            </p>
          )}
        </div>
      )}

      {!active ? (
        <Card>
          <Empty>{t("duties.active.empty")}</Empty>
          {activeTypes.length === 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p className="text-sm text-mute">{t("duties.active.noTypesHint")}</p>
              <Link href="/settings#settings-duties" className={btn.secondary}>
                <Settings aria-hidden />
                {t("duties.active.openSettings")}
              </Link>
            </div>
          )}
        </Card>
      ) : (
        <ActivePlanView
          dutyTypes={activeTypes}
          assignments={active.assignments}
          students={students}
          groups={groups}
        />
      )}
    </div>
  );
}

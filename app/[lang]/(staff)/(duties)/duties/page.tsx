import Link from "next/link";
import { Suspense } from "react";
import { Archive, Copy, FileEdit, Pencil, Settings } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PageActions } from "@/components/page-actions";
import { DutiesArchiveSkeleton, DutiesSkeleton } from "@/components/skeleton";
import { Badge, Card, Empty, PageHeader, btn } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/groups";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { formatRoundTitle, publishedNotifiedCount } from "@/modules/duties/plans-model";
import { ArchiveCard } from "@/modules/duties/archive-card";
import { PlannedCard } from "@/modules/duties/planned-card";
import { startDraft } from "./actions";
import { StartRoundButton, StartRoundPageAction } from "./start-round-button";
import { DutiesWorkspace } from "./duties-workspace";
import { PublishedToast } from "./published-toast";
import { DUTY_TYPES_HREF } from "@/modules/duties/links";

export const generateMetadata = pageTitle("duties.active.title");

/**
 * Staff Duties page (`/duties`): the Current round readout of the active round, with the shared
 * draft banner and Start new round / Copy active plan actions at the top. The Round matrix of every
 * round is on `/duties/archive`. A publish lands here with `?published=N` and is confirmed in a toast.
 */
export default async function DutiesPage({ searchParams }: PageProps<"/[lang]/duties">) {
  const { t } = await getI18n();
  return (
    <>
      <Suspense fallback={null}>
        <PublishedNotice searchParams={searchParams} />
      </Suspense>
      <div className="print:hidden">
        <PageHeader title={t("duties.active.title")} />
      </div>
      <Suspense fallback={<DutiesSkeleton label={t("common.loading")} />}>
        <DutiesSection />
      </Suspense>
      <Suspense fallback={<DutiesArchiveSkeleton />}>
        <PlannedCard />
        <ArchiveCard />
      </Suspense>
    </>
  );
}

/** "Plan published · N students notified", when a publish just landed here. */
async function PublishedNotice({ searchParams }: Pick<PageProps<"/[lang]/duties">, "searchParams">) {
  const notifiedCount = publishedNotifiedCount((await searchParams).published);
  return notifiedCount === null ? null : <PublishedToast notifiedCount={notifiedCount} />;
}

async function DutiesSection() {
  const [{ supabase, staff }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const [{ rounds, students }, draft, allTypes, groups] = await Promise.all([
    plans.publishedRounds(supabase),
    plans.draftPlanMeta(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
  ]);

  const activeTypes = catalog.activeDutyTypes(allTypes);
  const activeRound = rounds.find((r) => r.plan.status === "active") ?? null;
  const activeTitle = activeRound
    ? formatRoundTitle(activeRound.plan, activeRound.roundNumber, f.date, f.number)
    : null;

  return (
    <div className="flex flex-col gap-4">
      {/* The phone's floating button: the draft when one is open, else a new round (StartRoundButton); then the archive. */}
      <PageActions
        actions={[
          ...(draft
            ? [{ key: "round", label: t("duties.active.continueDraft"), icon: <FileEdit />, order: 0, href: "/duties/draft" }]
            : []),
          { key: "archive", label: t("duties.nav.archive"), icon: <Archive />, order: 1, href: "/duties/archive" },
        ]}
      />
      {/* Outside the card below, which is hidden on a phone: the floating button's failure toast must show. */}
      {!draft && <StartRoundPageAction copyFromPlanId={activeRound?.plan.id} />}
      {/* Open-draft status banner OR active round header + Start new round / Copy active actions */}
      <div className="flex flex-col gap-4 print:hidden">
        {draft ? (
          <Card>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="pine">{t("duties.badges.draft")}</Badge>
                  <p className="text-sm font-bold text-ink-strong">
                    {draft.title
                      ? t("duties.active.draftOpenNamed", { title: draft.title })
                      : t("duties.active.draftOpenTitle")}
                  </p>
                </div>
                <p className="mt-1 text-xs text-mute">{t("duties.active.draftOpenNote")}</p>
              </div>
              <Link href="/duties/draft" className={`${btn.primary} shrink-0 max-md:hidden`}>
                <FileEdit aria-hidden />
                {t("duties.active.continueDraft")}
              </Link>
            </div>
          </Card>
        ) : (
          <Card>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                {activeRound ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-ink-strong">{activeTitle}</h2>
                      <Badge tone="pine">{t("duties.badges.active")}</Badge>
                      <Link href="/duties/edit" className={btn.ghost}>
                        <Pencil aria-hidden />
                        {t("duties.planEdit.open")}
                      </Link>
                    </div>
                    {activeRound.plan.publishedAt && (
                      <p className="mt-0.5 text-xs text-mute">
                        {activeRound.plan.publishedByName
                          ? t("duties.active.publishedMeta", {
                              time: f.dateTime(activeRound.plan.publishedAt),
                              name: activeRound.plan.publishedByName,
                            })
                          : t("duties.active.publishedMetaNoAuthor", {
                              time: f.dateTime(activeRound.plan.publishedAt),
                            })}
                      </p>
                    )}
                  </>
                ) : (
                  // Said outright: below, the newest round reads like a current one but is archived.
                  <>
                    <h2 className="text-base font-bold text-ink-strong">{t("duties.active.noActive")}</h2>
                    {rounds.length > 0 && <p className="mt-0.5 text-xs text-mute">{t("duties.active.noActiveNote")}</p>}
                  </>
                )}
              </div>

              {/* On a phone, Start new round and Copy active plan are page actions. */}
              <div className="flex flex-wrap items-center gap-2 max-md:hidden">
                <StartRoundButton />
                {activeRound && (
                  <ActionForm action={startDraft}>
                    <input type="hidden" name="copyFromPlanId" value={activeRound.plan.id} />
                    <SubmitButton variant="secondary">
                      <Copy aria-hidden />
                      {t("duties.active.copyActive")}
                    </SubmitButton>
                  </ActionForm>
                )}
              </div>
            </div>
          </Card>
        )}

        {/* When a draft banner is on top, show active round metadata quietly inline */}
        {draft && activeRound && (
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-ink-strong">{activeTitle}</h2>
              <Badge tone="pine">{t("duties.badges.active")}</Badge>
              <Link href="/duties/edit" className={btn.ghost}>
                <Pencil aria-hidden />
                {t("duties.planEdit.open")}
              </Link>
            </div>
            {activeRound.plan.publishedAt && (
              <p className="text-xs text-mute">
                {activeRound.plan.publishedByName
                  ? t("duties.active.publishedMeta", {
                      time: f.dateTime(activeRound.plan.publishedAt),
                      name: activeRound.plan.publishedByName,
                    })
                  : t("duties.active.publishedMetaNoAuthor", {
                      time: f.dateTime(activeRound.plan.publishedAt),
                    })}
              </p>
            )}
          </div>
        )}
      </div>

      {rounds.length === 0 ? (
        <Card>
          <Empty>{t("duties.active.empty")}</Empty>
          {activeTypes.length === 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p className="text-sm text-mute">{t("duties.active.noTypesHint")}</p>
              <Link href={DUTY_TYPES_HREF} className={btn.secondary}>
                <Settings aria-hidden />
                {t("duties.active.openSettings")}
              </Link>
            </div>
          )}
        </Card>
      ) : (
        <>
          {activeTypes.length === 0 && (
            <Card className="print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-mute">{t("duties.active.noTypesHint")}</p>
                <Link href={DUTY_TYPES_HREF} className={btn.secondary}>
                  <Settings aria-hidden />
                  {t("duties.active.openSettings")}
                </Link>
              </div>
            </Card>
          )}
          <DutiesWorkspace
            facilityName={staff.facilityName}
            rounds={rounds}
            dutyTypes={allTypes}
            students={students}
            groups={groups}
          />
        </>
      )}
    </div>
  );
}

import Link from "next/link";
import { Suspense } from "react";
import { History } from "lucide-react";
import { ListSkeleton } from "@/components/skeleton";
import { Badge, Card, Empty, PageHeader, btn } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/groups";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { withStudents } from "@/modules/duties/plans-model";
import { ArchiveMatrix } from "./archive-matrix";

export const generateMetadata = pageTitle("duties.archive.title");

/**
 * Archived Duty plans browser (`/duties/archive`), with "Record past round" (ADR 0014) opening the
 * plan editor at `/duties/archive/record`. Opens on the Round matrix of every round, then lists every archived plan newest
 * first with sequential round number (`#N`), title (or formatted publish date fallback), publish
 * timestamp in facility time, publisher display name, and assignment counts.
 */
export default async function DutyArchivePage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("duties.archive.title")}>
        <Link href="/duties/archive/record" className={btn.secondary}>
          <History aria-hidden />
          {t("duties.pastRound.open")}
        </Link>
      </PageHeader>
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
        <ArchiveListSection />
      </Suspense>
    </>
  );
}

async function ArchiveListSection() {
  const [{ supabase }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const [list, { rounds, students }, plannedDetails, dutyTypes, groups] = await Promise.all([
    plans.archivedPlans(supabase),
    plans.publishedRounds(supabase),
    plans.plannedRoundDetails(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
  ]);

  return (
    <div className="flex flex-col gap-4">
      {rounds.length > 0 && (
        <ArchiveMatrix
          rounds={rounds}
          planned={plannedDetails.planned}
          dutyTypes={dutyTypes}
          students={withStudents(students, plannedDetails.students)}
          groups={groups}
        />
      )}
      {list.length === 0 ? (
        <Card>
          <Empty>{t("duties.archive.empty")}</Empty>
        </Card>
      ) : (
        <ArchiveList list={list} />
      )}
    </div>
  );
}

async function ArchiveList({ list }: { list: Awaited<ReturnType<typeof plans.archivedPlans>> }) {
  const { t, f } = await getI18n();
  return (
    <Card>
      <ul className="-my-2 flex flex-col divide-y divide-line">
        {list.map((item) => {
          const planTitle =
            item.plan.title ?? (item.plan.publishedAt ? f.date(item.plan.publishedAt) : "");
          return (
            <li key={item.plan.id}>
              <Link
                href={`/duties/${item.plan.publicId}`}
                className="-mx-2 flex flex-col gap-1.5 rounded-[0.75rem] px-2 py-3 transition-colors hover:bg-surface-hover sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge tone="neutral">#{f.number(item.roundNumber)}</Badge>
                    <span className="truncate text-sm font-bold text-ink">{planTitle}</span>
                  </span>
                  {item.plan.publishedAt && (
                    <span className="mt-0.5 text-xs text-mute">
                      {item.plan.publishedByName
                        ? t("duties.active.publishedMeta", {
                            time: f.dateTime(item.plan.publishedAt),
                            name: item.plan.publishedByName,
                          })
                        : t("duties.active.publishedMetaNoAuthor", {
                            time: f.dateTime(item.plan.publishedAt),
                          })}
                    </span>
                  )}
                </span>

                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone="slate">
                    {t("duties.archive.dutyCount", { count: item.coveredDutyTypeCount })}
                  </Badge>
                  <Badge tone="slate">
                    {t("duties.archive.studentCount", { count: item.assignedStudentCount })}
                  </Badge>
                  {item.assignedStudentCount > 0 && (
                    <span className="text-xs text-mute">
                      {t("duties.archive.studentActiveCount", {
                        active: item.assignedActiveStudentCount,
                        total: item.assignedStudentCount,
                      })}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

import Link from "next/link";
import { Suspense } from "react";
import { ListSkeleton } from "@/components/skeleton";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as plans from "@/modules/duties/plans";

export const generateMetadata = pageTitle("duties.archive.title");

/**
 * Read-only archived Duty plans browser (`/duties/archive`). Lists every archived plan newest
 * first with sequential round number (`#N`), title (or formatted publish date fallback), publish
 * timestamp in facility time, publisher display name, and assignment counts.
 */
export default async function DutyArchivePage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("duties.archive.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
        <ArchiveListSection />
      </Suspense>
    </>
  );
}

async function ArchiveListSection() {
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const [list, roundNumbers] = await Promise.all([
    plans.archivedPlans(supabase),
    plans.publishedRoundNumbers(supabase),
  ]);

  if (list.length === 0) {
    return (
      <Card>
        <Empty>{t("duties.archive.empty")}</Empty>
      </Card>
    );
  }

  return (
    <Card>
      <ul className="-my-2 flex flex-col divide-y divide-line">
        {list.map((item) => {
          const roundNumber = roundNumbers.get(item.plan.id) ?? null;
          const planTitle =
            item.plan.title ?? (item.plan.publishedAt ? f.date(item.plan.publishedAt) : "");
          return (
            <li key={item.plan.id}>
              <Link
                href={`/duties/${item.plan.id}`}
                className="-mx-2 flex flex-col gap-1.5 rounded-[0.75rem] px-2 py-3 transition-colors hover:bg-surface-hover sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex flex-wrap items-center gap-2">
                    {roundNumber !== null && (
                      <Badge tone="neutral">#{f.number(roundNumber)}</Badge>
                    )}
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

import Link from "next/link";
import { Suspense } from "react";
import { ListSkeleton } from "@/components/skeleton";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as plans from "@/modules/duties/plans";

export const generateMetadata = pageTitle("duties.planned.title");

/** Planned rounds (`/duties/planned`, ADR 0018), in publish-time order, each opening at `/duties/<publicId>`. */
export default async function PlannedRoundsPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("duties.planned.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={3} />}>
        <PlannedListSection />
      </Suspense>
    </>
  );
}

async function PlannedListSection() {
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const { planned, students } = await plans.plannedRoundDetails(supabase);

  if (planned.length === 0) {
    return (
      <Card>
        <Empty>{t("duties.planned.empty")}</Empty>
      </Card>
    );
  }

  const inactive = new Set(students.filter((s) => !s.isActive).map((s) => s.id));
  return (
    <Card>
      <ul className="-my-2 flex flex-col divide-y divide-line">
        {planned.map(({ plan, assignments }) => {
          const studentIds = new Set(assignments.map((a) => a.studentId));
          const inactiveCount = [...studentIds].filter((id) => inactive.has(id)).length;
          const time = f.dateTime(plan.publishedAt!);
          return (
            <li key={plan.id}>
              <Link
                href={`/duties/${plan.publicId}`}
                className="-mx-2 flex flex-col gap-1.5 rounded-[0.75rem] px-2 py-3 transition-colors hover:bg-surface-hover sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge tone="info">{t("duties.badges.planned")}</Badge>
                    <span className="truncate text-sm font-bold text-ink">
                      {plan.title ?? t("duties.planned.label", { time })}
                    </span>
                  </span>
                  <span className="mt-0.5 text-xs text-mute">
                    {plan.publishedByName
                      ? t("duties.planned.meta", { time, name: plan.publishedByName })
                      : t("duties.planned.metaNoAuthor", { time })}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone="slate">{t("duties.archive.studentCount", { count: studentIds.size })}</Badge>
                  {inactiveCount > 0 && (
                    <Badge tone="warn">{t("duties.planned.inactiveCount", { count: inactiveCount })}</Badge>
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

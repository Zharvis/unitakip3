import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import * as plans from "@/modules/duties/plans";
import { planHref } from "@/modules/duties/plans-model";

/**
 * The Taslak page's Scheduled publishing section (`#planned`, ADR 0018): every Scheduled plan in
 * publish-time order, each opening at `/duties/draft/<publicId>`. The old `/duties/planned` redirects here.
 */
export async function PlannedSection() {
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const { planned, students } = await plans.plannedRoundDetails(supabase);
  const inactive = new Set(students.filter((s) => !s.isActive).map((s) => s.id));

  return (
    <section id="planned" aria-labelledby="planned-heading" className="mt-6 scroll-mt-20 print:hidden">
      <h2 id="planned-heading" className="mb-2 px-1 text-base font-bold text-ink-strong">
        {t("duties.planned.title")}
      </h2>
      <Card>
        {planned.length === 0 ? (
          <p className="text-sm text-mute">{t("duties.planned.empty")}</p>
        ) : (
          <ul className="-my-2 flex flex-col divide-y divide-line">
            {planned.map(({ plan, assignments }) => {
              const studentIds = new Set(assignments.map((a) => a.studentId));
              const inactiveCount = [...studentIds].filter((id) => inactive.has(id)).length;
              const time = f.dateTime(plan.publishedAt!);
              return (
                <li key={plan.id}>
                  <Link
                    href={planHref(plan)}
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
        )}
      </Card>
    </section>
  );
}

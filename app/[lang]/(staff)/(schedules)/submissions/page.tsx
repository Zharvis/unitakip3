import Link from "next/link";
import { Suspense } from "react";
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, X } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import { getGroups } from "@/lib/groups";
import { groupFilter } from "@/lib/group-kind";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { studentHref } from "@/lib/routes";
import { manifest } from "@/modules/schedules/manifest";
import { SCHEDULE_FLAGS, scheduleFlagFilter } from "@/modules/schedules/schedule-flags";
import * as uniPlan from "@/modules/schedules/uni-plan";
import { uniPlanRows, uniPlanSort, uniPlansHref, type UniPlanSort } from "@/modules/schedules/uni-plan-rows";
import { pendingQueue } from "@/modules/schedules/uni-plan-submission";
import { Badge, Card, Dot, Empty, PageHeader, btn } from "@/components/ui";
import { ListSkeleton } from "@/components/skeleton";
import { UniPlansGroupFilter } from "./group-filter";

export const generateMetadata = pageTitle("nav.uniPlans");

type Props = PageProps<"/[lang]/submissions">;

/**
 * Schedules' Uni plans section: the Uni plan submissions waiting for review first (see
 * docs/CONTEXT.md), then every active Student's Uni plan status. `?group=` narrows the status
 * table to one Group or Club, `?attention=` to the Students with one schedule flag
 * (`modules/schedules/schedule-flags.ts`), and `?sort=` orders it by last change.
 */
export default async function UniPlansPage({ searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("nav.uniPlans")} />
      <div className="flex flex-col gap-6">
        <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={3} />}>
          <WaitingSubmissions />
        </Suspense>
        <Suspense fallback={<ListSkeleton label={t("common.loading")} />}>
          <UniPlanStatus searchParams={searchParams} />
        </Suspense>
      </div>
    </>
  );
}

/** Pending submissions, oldest first; each is reviewed on its Student's page. */
async function WaitingSubmissions() {
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const submissions = await pendingQueue(supabase);

  return (
    <Card>
      <h2 className="text-base font-bold">{t("schedules.uniPlans.waiting")}</h2>
      <p className="mt-1 mb-3 text-sm text-mute">{t("submissions.note")}</p>
      {submissions.length === 0 ? (
        <Empty>{t("submissions.none")}</Empty>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {submissions.map((s) => (
            <li key={s.id} className="border-t border-line first:border-t-0">
              <Link
                href={`${studentHref(s.student_id, { tab: manifest.id })}#pending-submission`}
                className="flex flex-wrap items-center gap-x-4 gap-y-0.5 rounded-[0.75rem] px-2 py-2.5 text-sm hover:bg-sunken"
              >
                <span className="font-semibold">
                  {s.student && t("common.fullName", { first: s.student.first_name, last: s.student.last_name })}
                </span>
                <span className="text-mute">
                  {t("submissions.submittedAt", { time: f.dateTime(s.submitted_at) })}
                </span>
                <span className="text-mute">{t("submissions.entryCount", { count: s.entryCount })}</span>
                <span className="ms-auto inline-flex items-center gap-1 font-semibold text-pine">
                  {t("submissions.review")}
                  <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Every active Student's Uni plan status, with the schedule flags as counted filters. */
async function UniPlanStatus({ searchParams }: Pick<Props, "searchParams">) {
  const [{ supabase }, { t, f }, sp] = await Promise.all([requireStaff(), getI18n(), searchParams]);
  const [{ data: students }, groups, freshness] = await Promise.all([
    supabase
      .from("students")
      .select(
        "id, first_name, last_name, is_active, outside_paused, travel_minutes, group_members(groups(id, name, color, kind)), student_schedule_entries(count), latest:uni_plan_submissions(status)",
      )
      .eq("is_active", true)
      // The latest submission of any status, as My week reads it.
      .order("submitted_at", { referencedTable: "latest", ascending: false })
      .order("id", { referencedTable: "latest", ascending: false })
      .limit(1, { referencedTable: "latest" })
      .then(check),
    getGroups(supabase),
    uniPlan.outOfDateAll(supabase),
  ]);
  const groupId = groupFilter(sp.group, groups);
  const attention = scheduleFlagFilter(sp.attention);
  const sort = uniPlanSort(sp.sort);
  const { rows, counts } = uniPlanRows(
    students.map((s) => ({
      id: s.id,
      name: t("common.fullName", { first: s.first_name, last: s.last_name }),
      groups: s.group_members.flatMap((m) => (m.groups ? [m.groups] : [])),
      lastChanged: freshness.lastChanged.get(s.id) ?? null,
      isActive: s.is_active,
      uniEntries: s.student_schedule_entries[0]?.count ?? 0,
      latestSubmission: s.latest[0]?.status ?? null,
      travelMinutes: s.travel_minutes,
      outsidePaused: s.outside_paused,
      uniPlanOutOfDate: freshness.outOfDate.has(s.id),
    })),
    { groupId, flag: attention, sort },
    f.compare,
  );
  // Without "Uni plans expected from", nobody is out of date: no filter to offer.
  const offered = SCHEDULE_FLAGS.filter(
    (flag) => flag !== "outOfDate" || freshness.expectedFrom !== null || attention === flag,
  );
  const changed = (at: string | null) =>
    at === null ? (
      <span className="text-mute">{t("students.uniPlanChanged.never")}</span>
    ) : (
      <time dateTime={at}>{f.date(at)}</time>
    );
  const flagBadges = (flags: readonly (typeof SCHEDULE_FLAGS)[number][]) =>
    flags.map((flag) => (
      <Badge key={flag} tone="amber">
        {t(`students.attention.${flag}`)}
      </Badge>
    ));
  // The header's sort links: Name clears the sort, Last changed starts oldest first, then flips.
  const byName = uniPlansHref({ group: groupId, attention, sort: null });
  const byChange = uniPlansHref({ group: groupId, attention, sort: sort === "asc" ? "desc" : "asc" });

  return (
    <Card>
      <h2 className="text-base font-bold">{t("schedules.uniPlans.status")}</h2>
      <p className="mt-1 mb-3 text-sm text-mute">{t("schedules.uniPlans.statusNote")}</p>
      {students.length === 0 ? (
        <Empty>{t("schedules.uniPlans.noStudents")}</Empty>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-end gap-x-6 gap-y-3">
            {groups.length > 0 && (
              <UniPlansGroupFilter value={groupId} groups={groups} attention={attention} sort={sort} />
            )}
            <div role="group" aria-labelledby="attention-label" className="flex min-w-0 max-w-full flex-col gap-1">
              <span id="attention-label" className="text-xs font-bold text-mute">
                {t("students.attention.title")}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {offered.map((flag) => {
                  const on = attention === flag;
                  return (
                    <Link
                      key={flag}
                      // Picking the active filter again clears it.
                      href={uniPlansHref({ group: groupId, attention: on ? null : flag, sort })}
                      aria-current={on ? "true" : undefined}
                      className={on ? `${btn.secondary} !bg-sunken font-bold text-ink-strong` : btn.secondary}
                    >
                      {t(`students.attention.${flag}`)}
                      <span className={counts[flag] === 0 ? "text-faint" : on ? "" : "text-mute"}>
                        {f.number(counts[flag])}
                      </span>
                    </Link>
                  );
                })}
                {attention !== null && (
                  <Link href={uniPlansHref({ group: groupId, attention: null, sort })} className={btn.ghost}>
                    <X aria-hidden />
                    {t("students.attention.clear")}
                  </Link>
                )}
              </div>
            </div>
          </div>

          {rows.length === 0 ? (
            <Empty>{t(attention === null ? "students.groupFilterEmpty" : "students.attention.empty")}</Empty>
          ) : (
            <>
              {/* Phones (< md): a stacked list, so five columns don't overflow. */}
              <div className="md:hidden">
                <div className="flex flex-wrap items-center justify-end gap-3 border-b border-line pb-2 text-xs text-mute">
                  <SortLink href={byName} sort={sort === null ? "asc" : null}>
                    {t("students.columns.name")}
                  </SortLink>
                  <SortLink href={byChange} sort={sort}>
                    {t("students.columns.uniPlanChanged")}
                  </SortLink>
                </div>
                <ul className="-mx-4 divide-y divide-line text-sm">
                  {rows.map((r) => (
                    <li key={r.id} className="flex flex-col gap-1 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <Link href={studentHref(r.id)} className="min-w-0 break-words font-semibold text-ink hover:underline">
                          {r.name}
                        </Link>
                        {flagBadges(r.flags)}
                      </div>
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-mute">
                        <span className="inline-flex min-w-0 items-center gap-1">
                          {r.group && <Dot color={r.group.color} />}
                          <span className="truncate">{r.group?.name ?? t("students.groups.noGroup")}</span>
                        </span>
                        <span aria-hidden>·</span>
                        <span>
                          {t("students.columns.uniEntries")}:{" "}
                          <strong className="font-semibold text-ink">{f.number(r.uniEntries)}</strong>
                        </span>
                        <span aria-hidden>·</span>
                        <span>
                          {t("students.columns.uniPlanChanged")}: {changed(r.lastChanged)}
                        </span>
                      </p>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="-mx-1 hidden overflow-x-auto px-1 md:block">
                <table className="w-full text-sm">
                  <thead className="text-start text-xs text-mute">
                    <tr>
                      <th scope="col" className="pb-2 pe-3 text-start font-bold" aria-sort={sort === null ? "ascending" : undefined}>
                        <SortLink href={byName} sort={sort === null ? "asc" : null}>
                          {t("students.columns.name")}
                        </SortLink>
                      </th>
                      <th scope="col" className="pb-2 pe-3 text-start font-bold">
                        {t("schedules.uniPlans.group")}
                      </th>
                      <th scope="col" className="pb-2 pe-3 text-start font-bold">
                        {t("students.columns.uniEntries")}
                      </th>
                      <th
                        scope="col"
                        className="pb-2 pe-3 text-start font-bold"
                        aria-sort={sort === null ? undefined : sort === "asc" ? "ascending" : "descending"}
                      >
                        <SortLink href={byChange} sort={sort}>
                          {t("students.columns.uniPlanChanged")}
                        </SortLink>
                      </th>
                      <th scope="col" className="pb-2 text-start font-bold">
                        {t("students.attention.title")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <th scope="row" className="py-2 pe-3 text-start font-normal">
                          <Link href={studentHref(r.id)} className="font-medium hover:underline">
                            {r.name}
                          </Link>
                        </th>
                        <td className="py-2 pe-3">
                          {r.group ? (
                            <span className="inline-flex items-center gap-1">
                              <Dot color={r.group.color} />
                              {r.group.name}
                            </span>
                          ) : (
                            <span className="text-mute">{t("students.groups.noGroup")}</span>
                          )}
                        </td>
                        <td className="py-2 pe-3">{f.number(r.uniEntries)}</td>
                        <td className="py-2 pe-3">{changed(r.lastChanged)}</td>
                        <td className="py-2">
                          <div className="flex flex-wrap gap-1">{flagBadges(r.flags)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </Card>
  );
}

/** A column header that sorts the table, with an arrow when the table is sorted by its column. */
function SortLink({ href, sort, children }: { href: string; sort: UniPlanSort; children: React.ReactNode }) {
  const Icon = sort === null ? ArrowUpDown : sort === "asc" ? ArrowUp : ArrowDown;
  return (
    <Link
      href={href}
      // Sorting keeps the reader where they are in the table.
      scroll={false}
      className={`inline-flex items-center gap-1 font-bold hover:text-ink ${sort === null ? "" : "text-ink"}`}
    >
      {children}
      <Icon className={`size-3.5 ${sort === null ? "opacity-50" : ""}`} aria-hidden />
    </Link>
  );
}

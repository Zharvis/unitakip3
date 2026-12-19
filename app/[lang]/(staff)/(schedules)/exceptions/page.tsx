import Link from "next/link";
import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { groupFilter } from "@/lib/group-kind";
import { getGroups } from "@/lib/groups";
import { getLocations } from "@/modules/schedules/data";
import * as exceptions from "@/modules/schedules/exceptions";
import { byDay, overviewPeriod, pastByDay, periodWindow } from "@/modules/schedules/exception-days";
import { localToDate, localWeekday } from "@/lib/time";
import type { Metadata } from "next";
import { getI18n } from "@/lib/i18n/server";
import { studentHref } from "@/lib/routes";
import { EditableException } from "@/modules/schedules/components/exception-form";
import { AddExceptionButton } from "@/modules/schedules/components/exception-dialog";
import * as students from "@/lib/students";
import { ExceptionRow, ExceptionSummary } from "@/modules/schedules/components/exception-row";
import { ListSkeleton } from "@/components/skeleton";
import { ToastHost } from "@/components/toast-host";
import { Card, Empty, PageHeader } from "@/components/ui";
import { ClearAddParam } from "./clear-add-param";
import { OverviewFilters } from "./overview-filters";

type Props = PageProps<"/[lang]/exceptions">;

/** The page's title fits the view: upcoming Exceptions, or with `?past=` past ones. */
async function viewTitle(searchParams: Props["searchParams"]) {
  const [{ t }, sp] = await Promise.all([getI18n(), searchParams]);
  return t(overviewPeriod(sp).kind === "past" ? "exceptionsOverview.titlePast" : "exceptionsOverview.title");
}

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: await viewTitle(searchParams) };
}

async function ViewTitle({ searchParams }: Pick<Props, "searchParams">) {
  return viewTitle(searchParams);
}

/**
 * Upcoming Exceptions: everyone's running and upcoming Exceptions in a period (today and the next
 * `?days=`), running ones under "Now", the rest under the facility-local day they start. With
 * `?past=` (last week, the last 30 days) it looks back instead: every Exception in that range under
 * the day it starts, newest first, the ended ones read-only. `?group=` narrows it to one Group or
 * Club, like the board's Group filter.
 */
export default async function ExceptionsPage({ searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader
        title={
          <Suspense fallback={t("exceptionsOverview.title")}>
            <ViewTitle searchParams={searchParams} />
          </Suspense>
        }
      >
        <Suspense fallback={null}>
          <AddFromOverview searchParams={searchParams} />
        </Suspense>
      </PageHeader>
      <Suspense fallback={<ListSkeleton label={t("common.loading")} />}>
        <Overview searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/**
 * Adds an Exception for a Student picked in the dialog: the active students, or with the Group
 * filter the active members of that Group or Club.
 */
async function AddFromOverview({ searchParams }: Pick<Props, "searchParams">) {
  const [{ supabase }, sp] = await Promise.all([requireStaff(), searchParams]);
  const [groups, locations] = await Promise.all([getGroups(supabase), getLocations(supabase)]);
  const listed = await students.active(supabase, { groupId: groupFilter(sp.group, groups)?.id ?? null });
  return (
    <>
      <AddExceptionButton
        target={{ kind: "pick", students: listed }}
        locations={locations}
        variant="primary"
        pageAction={{ order: 0 }}
        defaultOpen={sp.add === "1"}
      />
      {/* The dialog is open by now; the link that opened it must not reopen it. */}
      {sp.add === "1" && <ClearAddParam />}
    </>
  );
}

async function Overview({ searchParams }: Pick<Props, "searchParams">) {
  const [{ supabase }, { t, f }, sp] = await Promise.all([requireStaff(), getI18n(), searchParams]);
  const period = overviewPeriod(sp);
  const [groups, locations] = await Promise.all([getGroups(supabase), getLocations(supabase)]);
  const selectedGroup = groupFilter(sp.group, groups);
  const groupId = selectedGroup?.id ?? null;
  const groupPublicId = selectedGroup?.publicId ?? null;

  const now = new Date();
  const listed = await exceptions.inPeriod(supabase, { ...periodWindow(now, period), groupId });
  const { now: running, days: upcoming } = period.kind === "past" ? { now: [], days: pastByDay(listed) } : byDay(listed, now);

  const dayTitle = (day: string) => {
    const noon = localToDate(`${day}T12:00`);
    return t("exceptionsOverview.day", { weekday: f.weekday(localWeekday(noon), "long"), date: f.date(noon) });
  };
  // Under a day heading the start's date is the heading's. An ended Exception (only listed when
  // looking back) is read-only: no Edit or Remove.
  const rows = (list: exceptions.PeriodException[], range: "full" | "day") => (
    <ul className="flex flex-col divide-y divide-line text-sm">
      {list.map((e) => {
        const summary = (
          <ExceptionSummary
            exception={e}
            t={t}
            f={f}
            range={range}
            showCreator={false}
            lead={
              <Link href={studentHref(e.student.publicId)} className="font-semibold hover:underline">
                {t("common.fullName", { first: e.student.firstName, last: e.student.lastName })}
              </Link>
            }
          />
        );
        return (
          <ExceptionRow key={e.id}>
            {new Date(e.endsAt) <= now ? (
              summary
            ) : (
              <EditableException exception={e} locations={locations}>
                {summary}
              </EditableException>
            )}
          </ExceptionRow>
        );
      })}
    </ul>
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-mute">{t(period.kind === "past" ? "exceptionsOverview.notePast" : "exceptionsOverview.note")}</p>
      <OverviewFilters period={period} groupPublicId={groupPublicId} groups={groups} />
      {/* Holds the toast after removing an Exception: its row (or the whole list) is gone by then. */}
      <ToastHost>
        {running.length === 0 && upcoming.length === 0 ? (
          <Empty>{t("exceptionsOverview.empty")}</Empty>
        ) : (
          <>
            {running.length > 0 && <Card title={t("exceptionsOverview.now")}>{rows(running, "full")}</Card>}
            {upcoming.map(({ day, items }) => (
              <Card key={day} title={dayTitle(day)}>
                {rows(items, "day")}
              </Card>
            ))}
          </>
        )}
      </ToastHost>
    </div>
  );
}

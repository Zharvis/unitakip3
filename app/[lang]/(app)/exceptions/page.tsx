import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, Trash2 } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { parseId } from "@/lib/action";
import { getGroups, getLocations } from "@/lib/data";
import * as exceptions from "@/lib/exceptions";
import { byDay, periodDays, periodEnd } from "@/lib/exception-days";
import { dateToLocal, localDayKey, localToDate, localWeekday } from "@/lib/time";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { EditableException } from "@/components/exception-form";
import { ListSkeleton } from "@/components/skeleton";
import { Card, Dot, Empty, PageHeader } from "@/components/ui";
import { deleteException, editException } from "../students/actions";
import { OverviewFilters } from "./overview-filters";

export const generateMetadata = pageTitle("exceptionsOverview.title");

type Props = PageProps<"/[lang]/exceptions">;

/**
 * Upcoming Exceptions: everyone's running and upcoming Exceptions in a period (today and the next
 * `?days=`), running ones under "Now", the rest under the facility-local day they start. `?group=`
 * narrows it to one Group or Club, like the board's Group filter.
 */
export default async function ExceptionsPage({ searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("exceptionsOverview.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} />}>
        <Overview searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Overview({ searchParams }: Pick<Props, "searchParams">) {
  const [{ supabase }, { t, f }, sp] = await Promise.all([requireStaff(), getI18n(), searchParams]);
  const days = periodDays(sp.days);
  const [groups, locations] = await Promise.all([getGroups(supabase), getLocations(supabase)]);
  // Like the board: a malformed id, or one that no longer exists (an old bookmark), shows everyone.
  const wanted = parseId(Array.isArray(sp.group) ? sp.group[0] : sp.group);
  const groupId = groups.some((g) => g.id === wanted) ? wanted : null;

  const now = new Date();
  const listed = await exceptions.inPeriod(supabase, { from: now, until: periodEnd(now, days), groupId });
  const { now: running, days: upcoming } = byDay(listed, now);

  const dayTitle = (day: string) => {
    const noon = localToDate(`${day}T12:00`);
    return t("exceptionsOverview.day", { weekday: f.weekday(localWeekday(noon), "long"), date: f.date(noon) });
  };
  // Under a day heading the start's date is the heading's; the end shows its date when it is another day.
  const when = (e: exceptions.Exception, sameDay: boolean) => {
    const endDay = localDayKey(e.endsAt) === localDayKey(e.startsAt);
    return (
      <span className="text-xs tabular-nums">
        {sameDay ? f.time(e.startsAt) : f.dateTime(e.startsAt)}
        <ArrowRight className="mx-1 inline size-3 rtl:rotate-180" aria-label={t("students.exceptions.range")} />
        {sameDay && endDay ? f.time(e.endsAt) : f.dateTime(e.endsAt)}
      </span>
    );
  };
  const rows = (list: exceptions.PeriodException[], sameDay: boolean) => (
    <ul className="flex flex-col divide-y divide-line text-sm">
      {list.map((e) => (
        <li key={e.id} className="flex flex-wrap items-center gap-3 py-2">
          <EditableException
            action={editException}
            locations={locations}
            id={e.id}
            values={{
              startsAt: dateToLocal(new Date(e.startsAt)),
              endsAt: dateToLocal(new Date(e.endsAt)),
              locationId: e.location.id,
              title: e.title,
              note: e.note,
            }}
            controls={
              <ActionForm action={deleteException}>
                <input type="hidden" name="id" value={e.id} />
                <SubmitButton variant="dangerIcon" title={t("students.exceptions.remove")}>
                  <Trash2 aria-hidden />
                </SubmitButton>
              </ActionForm>
            }
          >
            <Link href={`/students/${e.studentId}`} className="font-semibold hover:underline">
              {t("common.fullName", { first: e.student.firstName, last: e.student.lastName })}
            </Link>
            {when(e, sameDay)}
            <span className="font-medium">{e.title}</span>
            <span className="inline-flex items-center gap-1">
              <Dot color={e.location.color} />
              {e.location.name}
            </span>
            {e.note && <span className="text-mute">{e.note}</span>}
          </EditableException>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-mute">{t("exceptionsOverview.note")}</p>
      <OverviewFilters
        days={days}
        groupId={groupId}
        groups={[...groups].sort((a, b) => f.compare(a.name, b.name))}
      />
      {running.length === 0 && upcoming.length === 0 ? (
        <Empty>{t("exceptionsOverview.empty")}</Empty>
      ) : (
        <>
          {running.length > 0 && <Card title={t("exceptionsOverview.now")}>{rows(running, false)}</Card>}
          {upcoming.map(({ day, items }) => (
            <Card key={day} title={dayTitle(day)}>
              {rows(items, true)}
            </Card>
          ))}
        </>
      )}
    </div>
  );
}

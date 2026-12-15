// Attendance's part of staff Home (ADR 0016): the Attendance rate today and this week, each in its
// Rate band's colour (or "No Roll calls yet"), and the daily rates of the last 7 days against the 7
// days before, with gaps for days without a counted Cell. The part and each rate link to the Attendance Report for their range.
import "server-only";
import Link from "next/link";
import { staffHomePart } from "@/lib/staff-home";
import { SummaryCard } from "@/components/summary-card";
import type { I18n } from "@/lib/i18n/core";
import { dayWeekday } from "@/lib/time";
import { RateValue } from "./components/rate-value";
import { WeekChart } from "./components/week-chart";
import { homeRates, type HomeRates } from "./home-rates";
import { formatPercent, type DayRate, type Levels } from "./rate";
import { reportHref } from "./report-period";

function RateLink({ t, label, rate, levels, href }: { t: I18n["t"]; label: string; rate: number | null; levels: Levels; href: string }) {
  return (
    // min-w-0 and hyphens let a long word (German "Anwesenheitskontrollen") break on a phone
    // instead of pushing the other rate off the card.
    <Link href={href} className="flex min-w-0 flex-1 flex-col gap-1 rounded-lg px-2 py-2 transition-colors hover:bg-sunken">
      <span className="text-xs font-semibold text-mute">{label}</span>
      {rate === null ? (
        <span className="text-sm font-semibold text-ink break-words hyphens-auto">{t("attendance.home.none")}</span>
      ) : (
        <span className="text-lg">
          <RateValue t={t} value={rate} levels={levels} />
        </span>
      )}
    </Link>
  );
}

/**
 * The last 7 days against the 7 days before, each day over the same weekday a week earlier. The
 * chart is hidden from assistive technology; a table, visible to screen readers only, lists them.
 */
function Trend({ i18n, rates }: { i18n: I18n; rates: HomeRates }) {
  const { t, f } = i18n;
  const value = ({ day, percent }: DayRate) => ({
    percent,
    date: f.isoDate(day),
    text: percent === null ? t("attendance.home.gap") : formatPercent(t, percent),
  });
  const days = rates.trend.map(({ current, previous }) => ({
    key: current.day,
    weekday: dayWeekday(current.day),
    current: value(current),
    previous: value(previous),
  }));
  const legend = { current: t("attendance.home.recent"), previous: t("attendance.home.previous") };
  return (
    <figure className="flex flex-col gap-2 px-2">
      <WeekChart
        days={days.map(({ key, weekday, current, previous }) => ({
          key,
          label: f.weekday(weekday, "short"),
          title: f.weekday(weekday, "long"),
          current,
          previous,
        }))}
        ticks={[0, 50, 100].map((v) => ({ value: v, label: formatPercent(t, v) }))}
        legend={legend}
      />
      {/* sr-only on a wrapper, not the table: a <caption> is drawn outside the table box, so some
          browsers would leave it visible. */}
      <figcaption className="sr-only">
        <table>
          <caption>{t("attendance.home.trendLabel")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("attendance.home.day")}</th>
              <th scope="col">{t("attendance.home.rate")}</th>
            </tr>
          </thead>
          <tbody>
            {[...rates.trend.map((d) => d.previous), ...rates.trend.map((d) => d.current)].map((day) => (
              <tr key={day.day}>
                <th scope="row">{f.isoDate(day.day)}</th>
                <td>{value(day).text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </figcaption>
    </figure>
  );
}

/**
 * The Attendance rates as a card: on staff Home, and on the Roll calls page, where it is staff's way
 * on to the Report. `id` names the card on its page (card ids are unique per page). Each rate and the card's arrow open the Report for their range.
 */
export function RatesCard({ i18n, data, title, id = "attendance" }: { i18n: I18n; data: HomeRates; title?: string; id?: string }) {
  const { t } = i18n;
  return (
    <SummaryCard
      id={id}
      title={title ?? t("attendance.home.title")}
      link={{ href: reportHref({ period: data.trendPeriod }), label: t("attendance.home.report") }}
    >
      <div className="flex flex-col gap-3">
        <div className="flex gap-2">
          <RateLink t={t} label={t("attendance.home.today")} rate={data.today.percent} levels={data.levels} href={reportHref({ period: data.today.period })} />
          <RateLink t={t} label={t("attendance.home.week")} rate={data.week.percent} levels={data.levels} href={reportHref({ period: data.week.period })} />
        </div>
        <Trend i18n={i18n} rates={data} />
      </div>
    </SummaryCard>
  );
}

export const staffHomeParts = [
  staffHomePart({
    id: "attendance",
    order: 40,
    load: ({ supabase, now }) => homeRates(supabase, now),
    Part: ({ data, ctx: { i18n } }) => <RatesCard i18n={i18n} data={data} />,
  }),
];

// Attendance's part of staff Home (ADR 0016): the Attendance rate today and this week, each in its
// Rate band's colour (or "No Roll calls yet"), and a 14-day trend of daily rates with gaps for days
// without a counted Cell. The part and each rate link to the Attendance Report for their range.
import "server-only";
import Link from "next/link";
import { staffHomePart } from "@/lib/staff-home";
import { HomePartCard } from "@/components/home-part-card";
import type { I18n } from "@/lib/i18n/core";
import { Tip } from "@/components/ui/tooltip";
import { RateValue } from "./components/rate-value";
import { homeRates, type HomeRates } from "./home-rates";
import { band, formatPercent, type Band, type Levels } from "./rate";
import { reportHref } from "./report-period";

const BAR_TONES: Record<Band, string> = { green: "bg-ok", yellow: "bg-warn", red: "bg-danger" };

function RateLink({ t, label, rate, levels, href }: { t: I18n["t"]; label: string; rate: number | null; levels: Levels; href: string }) {
  return (
    <Link href={href} className="flex flex-1 flex-col gap-1 rounded-lg px-2 py-2 transition-colors hover:bg-sunken">
      <span className="text-xs font-semibold text-mute">{label}</span>
      {rate === null ? (
        <span className="text-sm font-semibold text-ink">{t("attendance.home.none")}</span>
      ) : (
        <span className="text-lg">
          <RateValue t={t} value={rate} levels={levels} />
        </span>
      )}
    </Link>
  );
}

/**
 * One bar per day on a fixed 0-100% scale, coloured by Rate band. A day without counted Cells has
 * no bar (a short dashed stub marks the gap). The picture is hidden from assistive technology; the
 * caption summarises it and a table, visible to screen readers only, lists every day.
 */
function Trend({ i18n, rates }: { i18n: I18n; rates: HomeRates }) {
  const { t, f } = i18n;
  const counted = rates.trend.filter((d) => d.percent !== null);
  const average = counted.reduce((sum, d) => sum + d.percent!, 0) / (counted.length || 1);
  return (
    <figure className="flex flex-col gap-2 px-2">
      <figcaption className="text-xs text-mute">
        <span className="font-semibold text-ink">{t("attendance.home.trend")}</span>{" "}
        {counted.length === 0 ? t("attendance.home.trendNone") : t("attendance.home.trendSummary", { average: average / 100, days: counted.length })}
      </figcaption>
      <div aria-hidden className="flex h-24 items-end gap-0.5 border-b border-line">
        {rates.trend.map(({ day, percent }) => (
          <Tip key={day} label={`${f.isoDate(day)}: ${percent === null ? t("attendance.home.gap") : formatPercent(t, percent)}`}>
            <div className="flex h-full flex-1 items-end">
              {percent === null ? (
                <div className="h-1 w-full border-t-2 border-dashed border-line" />
              ) : (
                <div
                  className={`w-full rounded-t-[4px] ${BAR_TONES[band(percent, rates.levels)]}`}
                  style={{ height: `${Math.max(percent, 2)}%` }}
                />
              )}
            </div>
          </Tip>
        ))}
      </div>
      <table className="sr-only">
        <caption>{t("attendance.home.trendLabel")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("attendance.home.day")}</th>
            <th scope="col">{t("attendance.home.rate")}</th>
          </tr>
        </thead>
        <tbody>
          {rates.trend.map(({ day, percent }) => (
            <tr key={day}>
              <th scope="row">{f.isoDate(day)}</th>
              <td>{percent === null ? t("attendance.home.gap") : formatPercent(t, percent)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export const staffHomeParts = [
  staffHomePart({
    id: "attendance",
    order: 40,
    load: ({ supabase, now }) => homeRates(supabase, now),
    Part: ({ data, ctx: { i18n } }) => {
      const { t } = i18n;
      return (
        <HomePartCard
          id="attendance"
          title={t("attendance.home.title")}
          link={{ href: reportHref({ period: data.trendPeriod }), label: t("attendance.home.report") }}
        >
          <div className="flex flex-col gap-3">
            <div className="flex gap-2">
              <RateLink t={t} label={t("attendance.home.today")} rate={data.today.percent} levels={data.levels} href={reportHref({ period: data.today.period })} />
              <RateLink t={t} label={t("attendance.home.week")} rate={data.week.percent} levels={data.levels} href={reportHref({ period: data.week.period })} />
            </div>
            <Trend i18n={i18n} rates={data} />
          </div>
        </HomePartCard>
      );
    },
  }),
];

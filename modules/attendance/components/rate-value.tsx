import type { I18n } from "@/lib/i18n/core";
import { band, formatPercent, type Band, type Levels } from "../rate";
import { Tip } from "@/components/ui/tooltip";

const TONES: Record<Band, string> = {
  green: "bg-ok-soft text-ok",
  yellow: "bg-warn-soft text-warn",
  red: "bg-danger-soft text-danger",
};

/**
 * An Attendance rate as staff read it (docs/CONTEXT.md, "Attendance rate" and "Rate band"): the
 * whole percentage (e.g. "92%"), in a fixed-width pill of its Rate band's colour, so every pill is
 * the same size whatever the number; red says "below X%" to screen readers. When `counted` is
 * given, the count is kept in the tooltip (`title`) so the badge stays compact. `value` is the
 * unrounded rate (0–100), which decides the band; null shows "—" with no band. `compact` tightens the pill on phones (below
 * `sm`) so it fits a narrow pinned column. Works on the server and the client: pass `t`.
 */
export function RateValue({
  t,
  value,
  counted,
  levels,
  compact = false,
  className = "",
}: {
  t: I18n["t"];
  value: number | null;
  counted?: number;
  levels: Levels;
  compact?: boolean;
  className?: string;
}) {
  if (value === null) {
    return (
      <Tip label={t("attendance.report.noRate")} describe plain>
        <span className={`text-mute ${className}`}>
          <span aria-hidden>—</span>
          <span className="sr-only">{t("attendance.report.noRate")}</span>
        </span>
      </Tip>
    );
  }
  const shown = band(value, levels);
  return (
    <Tip label={counted === undefined ? undefined : t("attendance.report.rateValue", { rate: value / 100, counted })} describe plain>
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-full py-0.5 font-semibold whitespace-nowrap tabular-nums ${
          compact ? "w-[3.5em] sm:w-[4.25em]" : "w-[4.25em]"
        } ${TONES[shown]} ${className}`}
      >
        {formatPercent(t, value)}
        {shown === "red" && (
          <span className="sr-only">, {t("attendance.report.redBand", { level: levels.lower / 100 })}</span>
        )}
      </span>
    </Tip>
  );
}

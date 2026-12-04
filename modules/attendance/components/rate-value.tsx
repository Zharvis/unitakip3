import { TriangleAlert } from "lucide-react";
import type { I18n } from "@/lib/i18n/core";
import { band, type Band, type Levels } from "../rate";

const TONES: Record<Band, string> = {
  green: "bg-ok-soft text-ok",
  yellow: "bg-warn-soft text-warn",
  red: "bg-danger-soft text-danger",
};

/**
 * An Attendance rate as staff read it (docs/CONTEXT.md, "Attendance rate" and "Rate band"): the
 * whole percentage, with how many Roll calls counted when `counted` is given (e.g. "92% (of 27)"),
 * in a pill of its Rate band's colour; red also carries a warning icon, so the band never rests on
 * colour alone. `value` is the unrounded rate (0–100), which decides the band; null shows "—"
 * with no band. Works on the server and the client: pass the caller's `t`.
 */
export function RateValue({
  t,
  value,
  counted,
  levels,
}: {
  t: I18n["t"];
  value: number | null;
  counted?: number;
  levels: Levels;
}) {
  if (value === null) {
    return (
      <span className="text-mute" title={t("attendance.report.noRate")}>
        <span aria-hidden>—</span>
        <span className="sr-only">{t("attendance.report.noRate")}</span>
      </span>
    );
  }
  const shown = band(value, levels);
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold whitespace-nowrap ${TONES[shown]}`}>
      {shown === "red" && (
        <TriangleAlert className="size-3.5 shrink-0" role="img" aria-label={t("attendance.report.redBand", { level: levels.lower / 100 })} />
      )}
      {counted === undefined
        ? t("attendance.percent", { value: value / 100 })
        : t("attendance.report.rateValue", { rate: value / 100, counted })}
    </span>
  );
}

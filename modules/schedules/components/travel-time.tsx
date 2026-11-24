import type { I18n } from "@/lib/i18n/core";

/**
 * "Travel time: 45 minutes" (or "not set yet"), read-only. Shared by the staff student page and
 * the student's own uni plan page.
 */
export function TravelTime({ minutes, t }: { minutes: number | null; t: I18n["t"] }) {
  return (
    <p className="mb-3 text-sm">
      <span className="font-semibold">{t("students.travelTime.label")}:</span>{" "}
      {minutes === null ? (
        <span className="text-mute">{t("students.travelTime.notSet")}</span>
      ) : (
        t("students.travelTime.minutes", { minutes })
      )}
    </p>
  );
}

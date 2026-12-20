"use client";

// The Used today warning (docs/modules/attendance.md, "Roll call title"): today's Roll calls under
// a title, who started each and when, open or saved, each with a link to open it. One the viewer
// can't open (a Roll call taker's view of one scoped to a Location) is named without a link.
import Link from "next/link";
import { useI18n } from "@/lib/i18n/client";
import { Badge, Notice, btn } from "@/components/ui";
import type { TodayRollCall } from "../roll-calls";

/** The Roll calls of `usedToday` under title `titleId` (none for no title). */
export function usedUnder(usedToday: readonly TodayRollCall[], titleId: number | null): TodayRollCall[] {
  return titleId === null ? [] : usedToday.filter((rc) => rc.titleId === titleId);
}

/**
 * `openLabel`: the link's text ("Open it" in the title picker, "Open the other one" inside a Roll
 * call). `heading`: false where a dialog already says the title was used today.
 */
export function UsedTodayWarning({
  rollCalls,
  openLabel,
  heading = true,
}: {
  rollCalls: readonly TodayRollCall[];
  openLabel?: string;
  heading?: boolean;
}) {
  const { t, f } = useI18n();
  const name = (rc: TodayRollCall) => rc.startedBy?.trim() || t("attendance.used.someone");
  const names = [...new Set(rollCalls.map(name))];
  return (
    <Notice tone="warn" block>
      {heading && <p className="font-bold">{t("attendance.used.heading")}</p>}
      <p>{t("attendance.used.summary", { names: f.list(names) })}</p>
      <ul className="flex flex-col gap-2">
        {rollCalls.map((rc) => (
          // One the viewer can't open has no public id here: its title and start tell it apart.
          <li key={rc.canOpen ? rc.publicId : `${rc.titleId}@${rc.startedAt}`} className="flex flex-wrap items-center gap-2 font-normal text-ink">
            {rc.canOpen ? (
              <>
                <span className="min-w-0 flex-1">
                  {t("attendance.used.started", { name: name(rc), time: f.time(rc.startedAt) })}{" "}
                  <Badge tone={rc.status === "open" ? "pine" : "neutral"}>
                    {t(rc.status === "open" ? "attendance.used.statusOpen" : "attendance.used.statusSaved")}
                  </Badge>
                </span>
                <Link href={`/attendance/${rc.publicId}`} className={btn.secondary}>
                  {openLabel ?? t("attendance.used.openIt")}
                </Link>
              </>
            ) : (
              <span className="text-mute">{t("attendance.used.hidden", { name: name(rc), time: f.time(rc.startedAt) })}</span>
            )}
          </li>
        ))}
      </ul>
    </Notice>
  );
}

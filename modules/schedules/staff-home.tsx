// Schedules' part of staff Home (ADR 0016): the board's room view at the current time, read-only,
// with the Group filter, linking to the Live board. While Holiday mode is in effect it says so and
// links to Holidays in Administration. No time picker, search or Exceptions overview (those stay on
// the Live board page).
import "server-only";
import Link from "next/link";
import { HomePartCard } from "@/components/home-part-card";
import { Notice } from "@/components/ui";
import { staffHomePart, type StaffHomeContext } from "@/lib/staff-home";
import { BoardNowRooms } from "./components/board-now-rooms";
import { boardNow, type BoardNowData } from "./board-now";
import { holidayModeText } from "./holiday-period";

/** Where Holidays are edited. Settings' Schedules category becomes Administration's (ADR 0016), and /settings/... redirects there. */
export const HOLIDAYS_HREF = "/settings/schedules#holidays";

function BoardNowPart({ data, ctx: { i18n } }: { data: BoardNowData; ctx: StaffHomeContext }) {
  const { t } = i18n;
  const holiday = holidayModeText(i18n, data.holidayMode, "board");
  return (
    <HomePartCard id="board" title={t("staffHome.boardNow")} link={{ href: "/board", label: t("nav.board"), showLabel: true }}>
      <div className="flex flex-col gap-3">
        {holiday && (
          <Notice tone="amber">
            {holiday}{" "}
            <Link href={HOLIDAYS_HREF} className="underline">
              {t("staffHome.holidays")}
            </Link>
          </Notice>
        )}
        <BoardNowRooms students={data.students} locations={data.locations} groups={data.groups} />
      </div>
    </HomePartCard>
  );
}

export const staffHomeParts = [staffHomePart({ id: "board", order: 30, load: boardNow, Part: BoardNowPart })];

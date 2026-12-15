// Schedules' part of staff Home (ADR 0016): the Live board's rooms and student cards at the current
// time, read-only, linking to the Live board. While Holiday mode is in effect it says so and links
// to Holidays in Administration. No time picker, Group filter, search or Exceptions overview (those
// stay on the Live board page).
import "server-only";
import Link from "next/link";
import { CalendarPlus } from "lucide-react";
import { PageActions } from "@/components/page-actions";
import { SummaryCard } from "@/components/summary-card";
import { Notice } from "@/components/ui";
import { staffHomePart, type StaffHomeContext } from "@/lib/staff-home";
import { AllBoardRooms } from "./components/board-rooms";
import { boardNow, type BoardSnapshot } from "./board-now";
import { holidayModeText } from "./holiday-period";
import { ADD_EXCEPTION_HREF, HOLIDAYS_HREF } from "./links";

function BoardNowPart({ data, ctx: { i18n } }: { data: BoardSnapshot; ctx: StaffHomeContext }) {
  const { t } = i18n;
  const holiday = holidayModeText(i18n, data.holidayMode, "board");
  return (
    <>
      <SummaryCard id="board" title={t("staffHome.boardNow")} link={{ href: "/board", label: t("nav.board"), showLabel: true }}>
        <div className="flex flex-col gap-3">
          {holiday && (
            <Notice tone="amber">
              {holiday}{" "}
              <Link href={HOLIDAYS_HREF} className="underline">
                {t("staffHome.holidays")}
              </Link>
            </Notice>
          )}
          <AllBoardRooms
            students={data.students}
            locations={data.locations}
            groups={data.groups}
            instant={data.instant}
            days={data.days}
          />
        </div>
      </SummaryCard>
    </>
  );
}

/**
 * Home's page action beyond search (the Core's): adding an Exception, which Schedules owns. A part
 * of its own that shows nothing, so it stays on a phone when the board part has no data or fails.
 */
function AddExceptionAction({ ctx: { i18n } }: { data: true; ctx: StaffHomeContext }) {
  return <PageActions actions={[{ key: "exception", label: i18n.t("students.exceptions.add"), icon: <CalendarPlus />, order: 1, href: ADD_EXCEPTION_HREF }]} />;
}

export const staffHomeParts = [
  staffHomePart({ id: "board", order: 30, load: boardNow, Part: BoardNowPart }),
  staffHomePart({ id: "addException", order: 31, load: async () => true as const, Part: AddExceptionAction }),
];

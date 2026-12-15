// The board's students at a moment, as the Live board and staff Home's board-now part (ADR 0016)
// show them: every active Student with where the board puts them and where they go next. Home's
// part reads it at the request's moment with the Locations (rooms), the Groups, whether Holiday mode
// is in effect and the day for the card previews. Read-only and always "now": no time travel, no
// search, no Group filter.
import "server-only";
import { getGroups, groupOf } from "@/lib/groups";
import { activeWithMemberships } from "@/lib/students";
import type { StaffHomeContext } from "@/lib/staff-home";
import type { I18n } from "@/lib/i18n/core";
import type { Supabase } from "@/lib/supabase";
import * as board from "@/modules/schedules/board";
import type { TimedBlock } from "@/modules/schedules/board";
import { getLocations } from "@/modules/schedules/data";
import * as holiday from "@/modules/schedules/holiday";
import type { HolidayMode } from "@/modules/schedules/holiday-period";
import type { LocationRole } from "@/modules/schedules/board-rooms";
import type { BoardDays } from "@/modules/schedules/components/day-preview";
import * as uniPlan from "@/modules/schedules/uni-plan";
import type { GroupKind } from "@/lib/group-kind";

type Translate = I18n["t"];

export type BoardStudent = {
  id: number;
  publicId: string;
  name: string;
  outsidePaused: boolean;
  /** Where they are now (`now.locationId`), which room lists them; null for none. */
  locationId: number | null;
  /** The Groups and Clubs the student is currently a member of, for the Group filter. */
  groupIds: readonly number[];
  /** The student's Group (Clubs don't count), which their room lists them under; null for none. */
  groupId: number | null;
  /** In the default block: nothing else places them. */
  byDefault: boolean;
  /** Their Uni plan is empty and not paused (`uniPlan.missing`). */
  uniPlanMissing: boolean;
  /** Where they are now (`board.now`). */
  now: TimedBlock;
  /** Where they go next (`board.next`); null when nothing changes before the end of tomorrow. */
  next: (TimedBlock & { startsAt: string }) | null;
};

export type BoardLocation = { id: number; name: string; color: string | null; role: LocationRole };

export type BoardGroup = { id: number; publicId: string; name: string; color: string | null; kind: GroupKind };

/** The board's row for every active Student that `board.now` places. */
export function boardStudents(
  t: Translate,
  {
    nowById,
    nextById,
    students,
    uniPlanMissing,
  }: {
    nowById: Map<number, TimedBlock>;
    nextById: Map<number, TimedBlock & { startsAt: string }>;
    students: Awaited<ReturnType<typeof activeWithMemberships>>;
    uniPlanMissing: Set<number>;
  },
): BoardStudent[] {
  const studentById = new Map(students.map((s) => [s.id, s]));
  return [...nowById.values()].flatMap((now) => {
    const s = studentById.get(now.studentId);
    if (!s) return [];
    return [
      {
        id: s.id,
        publicId: s.publicId,
        name: t("common.fullName", { first: s.firstName, last: s.lastName }),
        outsidePaused: s.outsidePaused,
        groupIds: s.memberships.map((m) => m.group_id),
        // Clubs don't split a room.
        groupId: groupOf(s.memberships),
        locationId: now.locationId,
        byDefault: now.block.source === "default",
        uniPlanMissing: uniPlanMissing.has(s.id),
        now,
        next: nextById.get(s.id) ?? null,
      },
    ];
  });
}

/** Every student's blocks on the day of `at`, for the card previews; null when reading them fails. */
export function boardDays(supabase: Supabase, t: Translate, at: Date): Promise<BoardDays> {
  return board
    .day(supabase, t, at)
    .then((byStudent) => Object.fromEntries(byStudent))
    .catch(() => null);
}

export type BoardNowData = {
  students: BoardStudent[];
  locations: BoardLocation[];
  groups: BoardGroup[];
  holidayMode: HolidayMode;
  /** ISO instant the data is for. */
  instant: string;
  /** Every student's day, streamed after the rooms for the card previews. */
  days: Promise<BoardDays>;
};

export async function boardNow({ supabase, i18n, now }: StaffHomeContext): Promise<BoardNowData> {
  const { t } = i18n;
  // Not awaited: it streams in after the rooms, and a failure only means the previews say so.
  const days = boardDays(supabase, t, now);
  const [nowById, nextById, students, locations, groups, uniPlanMissing, holidayMode] = await Promise.all([
    board.now(supabase, t, now),
    board.next(supabase, t, now),
    activeWithMemberships(supabase),
    getLocations(supabase),
    getGroups(supabase),
    uniPlan.missing(supabase, now),
    holiday.at(supabase, now),
  ]);
  return {
    students: boardStudents(t, { nowById, nextById, students, uniPlanMissing }),
    locations: locations.map((l) => ({ id: l.id, name: l.name, color: l.color, role: l.role })),
    groups,
    holidayMode,
    instant: now.toISOString(),
    days,
  };
}

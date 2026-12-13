// What staff Home's board-now part reads (ADR 0016): every active Student with where the board
// puts them at the request's moment, the Locations (rooms) and the Groups for the filter, and
// whether Holiday mode is in effect. Read-only and always "now": no time travel, no search.
import "server-only";
import { getGroups, groupOf } from "@/lib/groups";
import { activeWithMemberships } from "@/lib/students";
import type { StaffHomeContext } from "@/lib/staff-home";
import * as board from "@/modules/schedules/board";
import type { Block } from "@/modules/schedules/block";
import { getLocations } from "@/modules/schedules/data";
import * as holiday from "@/modules/schedules/holiday";
import type { HolidayMode } from "@/modules/schedules/holiday-period";
import type { LocationRole } from "@/modules/schedules/board-rooms";
import * as uniPlan from "@/modules/schedules/uni-plan";
import type { GroupKind } from "@/lib/group-kind";

export type BoardNowStudent = {
  id: number;
  publicId: string;
  name: string;
  /** The Groups and Clubs the student is a member of, for the Group filter. */
  groupIds: number[];
  /** The student's Group (Clubs don't count), which their room lists them under. */
  groupId: number | null;
  locationId: number | null;
  byDefault: boolean;
  uniPlanMissing: boolean;
  block: Block;
  endsAt: string | null;
};

export type BoardNowData = {
  students: BoardNowStudent[];
  locations: { id: number; name: string; color: string | null; role: LocationRole }[];
  groups: { id: number; publicId: string; name: string; color: string | null; kind: GroupKind }[];
  holidayMode: HolidayMode;
  /** ISO instant the data is for. */
  instant: string;
};

export async function boardNow({ supabase, i18n, now }: StaffHomeContext): Promise<BoardNowData> {
  const { t } = i18n;
  const [nowById, students, locations, groups, missing, holidayMode] = await Promise.all([
    board.now(supabase, t, now),
    activeWithMemberships(supabase),
    getLocations(supabase),
    getGroups(supabase),
    uniPlan.missing(supabase, now),
    holiday.at(supabase, now),
  ]);
  const byId = new Map(students.map((s) => [s.id, s]));
  return {
    students: [...nowById.values()].flatMap((b) => {
      const s = byId.get(b.studentId);
      if (!s) return [];
      return [
        {
          id: s.id,
          publicId: s.publicId,
          name: t("common.fullName", { first: s.firstName, last: s.lastName }),
          groupIds: s.memberships.map((m) => m.group_id),
          groupId: groupOf(s.memberships),
          locationId: b.locationId,
          byDefault: b.block.source === "default",
          uniPlanMissing: missing.has(s.id),
          block: b.block,
          endsAt: b.endsAt,
        },
      ];
    }),
    locations: locations.map((l) => ({ id: l.id, name: l.name, color: l.color, role: l.role })),
    groups,
    holidayMode,
    instant: now.toISOString(),
  };
}

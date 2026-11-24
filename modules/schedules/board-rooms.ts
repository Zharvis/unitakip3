import type { Database } from "@/lib/database.types";
import { foldForSearch } from "@/lib/search";

/** A location's system role; null for custom locations. */
export type LocationRole = Database["public"]["Enums"]["location_role"] | null;

/** What the arrangement needs to know about a location. */
export type RoomLocation = { id: number; name: string; role: LocationRole };
/** What the arrangement needs to know about a student. */
export type RoomStudent = {
  name: string;
  locationId: number | null;
  /** The Groups and Clubs the student is currently a member of (one id space). */
  groupIds: readonly number[];
  /** Placed by the default block (step 4 of the resolution rule): nothing else applies. */
  byDefault: boolean;
  /** Their Uni plan is empty and not paused, so it can't say whether they are at Uni. */
  uniPlanMissing: boolean;
};

export type Room<L extends RoomLocation, S extends RoomStudent> = { location: L; students: S[] };

export type RoomArrangement<L extends RoomLocation, S extends RoomStudent> = {
  /**
   * The fullest room, which gets the big column. Undefined when no room is shown, or when a Group
   * filter leaves every room empty (they all go to `empty`).
   */
  main: Room<L, S> | undefined;
  /** Other occupied rooms, by headcount descending. */
  side: Room<L, S>[];
  /** Rooms with nobody in them, in base order. Never present while searching. */
  empty: Room<L, S>[];
  /** Students with no location; undefined when there are none. */
  unplaced: S[] | undefined;
  /**
   * Students in the Facility by default only because they have no Uni plan, sorted by name: kept
   * out of the Facility room, as they may well be at Uni.
   */
  noUniPlan: S[];
  /** The students matching the Group filter and the search (all of them without either). */
  visible: S[];
  /** Whether the query has anything to search for once folded (blank or whitespace does not). */
  searching: boolean;
};

/**
 * Arranges the board's rooms: who is in which room, which room gets the main column, and which
 * rooms go to the side or the empty list. Students in a room are sorted by name with `compare`.
 */
export function arrangeRooms<L extends RoomLocation, S extends RoomStudent>({
  locations,
  students,
  query,
  groupId = null,
  compare,
}: {
  locations: L[];
  students: S[];
  query: string;
  /**
   * The Group filter: only this Group's or Club's members are placed. Null or omitted shows
   * everyone.
   */
  groupId?: number | null;
  /** Locale-aware name comparer. */
  compare: (a: string, b: string) => number;
}): RoomArrangement<L, S> {
  const q = foldForSearch(query);
  const members = groupId === null ? students : students.filter((s) => s.groupIds.includes(groupId));
  const visible = q ? members.filter((s) => foldForSearch(s.name).includes(q)) : members;

  const byLocation = new Map<number | "none" | "noUniPlan", S[]>();
  for (const s of visible) {
    const key = s.byDefault && s.uniPlanMissing ? "noUniPlan" : (s.locationId ?? "none");
    byLocation.set(key, [...(byLocation.get(key) ?? []), s]);
  }
  for (const list of byLocation.values()) list.sort((a, b) => compare(a.name, b.name));

  // The Facility first, then Uni, then custom locations by name. Keep in step with the SQL order
  // in `getLocations` (modules/schedules/data.ts).
  const order = (l: L) => (l.role === "facility" ? 0 : l.role === "uni" ? 1 : 2);
  const rooms: Room<L, S>[] = [...locations]
    .sort((a, b) => order(a) - order(b) || compare(a.name, b.name))
    .map((l) => ({ location: l, students: byLocation.get(l.id) ?? [] }))
    // While searching only rooms with a match stay; otherwise every room shows, empty ones quietly.
    .filter((r) => r.students.length > 0 || !q);

  // The fullest room gets the big column, so room size follows headcount. A Group filter with
  // nobody in any room gives it to none: every room stays quiet.
  const fullest = rooms.reduce<Room<L, S> | undefined>(
    (a, r) => (!a || r.students.length > a.students.length ? r : a),
    undefined,
  );
  const main = groupId !== null && !fullest?.students.length ? undefined : fullest;
  return {
    main,
    side: rooms.filter((r) => r !== main && r.students.length > 0).sort((a, b) => b.students.length - a.students.length),
    empty: rooms.filter((r) => r !== main && r.students.length === 0),
    unplaced: byLocation.get("none"),
    noUniPlan: byLocation.get("noUniPlan") ?? [],
    visible,
    searching: !!q,
  };
}

/** How many students the board places in the Facility, at Uni and elsewhere. */
export type Headcount = {
  facility: number;
  /** The Uni room, which holds travelling students too. */
  uni: number;
  /** Every other room, plus students with no location. */
  elsewhere: number;
  /** Listed under "No Uni plan": kept apart, not counted as Facility. */
  noUniPlan: number;
};

/** What counting needs to know about a student: where the board places them, not their name. */
export type HeadcountStudent = Pick<RoomStudent, "locationId" | "byDefault" | "uniPlanMissing"> & {
  /** Needed only with a Group filter. */
  groupIds?: readonly number[];
};

/**
 * Counts the rooms the board arranges for these students without the name search, so typing a
 * name doesn't change the totals; the Group filter applies. The four numbers add up to the students
 * after the Group filter. Names and their order don't change a count, so none are needed.
 */
export function countHeads({
  locations,
  students,
  groupId = null,
}: {
  locations: RoomLocation[];
  students: HeadcountStudent[];
  groupId?: number | null;
}): Headcount {
  const { main, side, empty, unplaced, noUniPlan } = arrangeRooms({
    locations,
    students: students.map((s) => ({ ...s, name: "", groupIds: s.groupIds ?? [] })),
    query: "",
    groupId,
    compare: () => 0,
  });
  const count = { facility: 0, uni: 0, elsewhere: unplaced?.length ?? 0, noUniPlan: noUniPlan.length };
  for (const room of [main, ...side, ...empty]) {
    if (!room) continue;
    const role = room.location.role;
    count[role === "facility" ? "facility" : role === "uni" ? "uni" : "elsewhere"] += room.students.length;
  }
  return count;
}

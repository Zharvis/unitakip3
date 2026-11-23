import { describe, expect, it } from "vitest";
import { arrangeRooms, countHeads, type RoomLocation } from "@/lib/board-rooms";

const compare = new Intl.Collator("en").compare;

const FACILITY: RoomLocation = { id: 1, name: "Facility", role: "facility" };
const UNI: RoomLocation = { id: 2, name: "Uni", role: "uni" };
const PITCH: RoomLocation = { id: 3, name: "Pitch", role: null };
const GYM: RoomLocation = { id: 4, name: "Gym", role: null };
const ATTIC: RoomLocation = { id: 5, name: "Attic", role: null };
const ZEN: RoomLocation = { id: 6, name: "Zen garden", role: null };
// Deliberately not in base order, and with custom names sorting before "Facility" and "Uni".
const LOCATIONS = [PITCH, ZEN, GYM, UNI, ATTIC, FACILITY];

let nextId = 100;
const student = (
  name: string,
  location: RoomLocation | null,
  groupIds: number[] = [],
  { byDefault = false, uniPlanMissing = false } = {},
) => ({
  id: nextId++,
  name,
  locationId: location?.id ?? null,
  groupIds,
  byDefault,
  uniPlanMissing,
});
/** In the Facility only because nothing else applies, with no Uni plan that could say otherwise. */
const withoutUniPlan = (name: string, groupIds: number[] = []) =>
  student(name, FACILITY, groupIds, { byDefault: true, uniPlanMissing: true });

const FOOTBALL = 10;
const CHESS = 11;

const names = (rooms: { location: RoomLocation }[]) => rooms.map((r) => r.location.name);

describe("arrangeRooms", () => {
  it("lists empty rooms Facility first, then Uni, then custom locations by name", () => {
    const { main, empty } = arrangeRooms({ locations: LOCATIONS, students: [], query: "", compare });
    // With nobody anywhere, the first room in base order takes the main column.
    expect(main?.location.name).toBe("Facility");
    expect(names(empty)).toEqual(["Uni", "Attic", "Gym", "Pitch", "Zen garden"]);
  });

  it("orders custom locations by name with the given locale-aware comparer", () => {
    const CAY: RoomLocation = { id: 7, name: "Çay bahçesi", role: null };
    const DOCTOR: RoomLocation = { id: 8, name: "Doktor", role: null };
    const BAHCE: RoomLocation = { id: 9, name: "Bahçe", role: null };
    const { empty } = arrangeRooms({
      locations: [DOCTOR, CAY, BAHCE, FACILITY],
      students: [],
      query: "",
      compare: new Intl.Collator("tr").compare,
    });
    expect(names(empty)).toEqual(["Bahçe", "Çay bahçesi", "Doktor"]);
  });

  it("gives the main column to the fullest room, whatever its place in base order", () => {
    // Zen garden is last in base order, yet the fullest room.
    const students = [student("Ada", ZEN), student("Ben", ZEN), student("Cem", FACILITY), student("Deniz", PITCH)];
    const { main, side } = arrangeRooms({ locations: LOCATIONS, students, query: "", compare });
    expect(main?.location.name).toBe("Zen garden");
    expect(names(side)).toEqual(["Facility", "Pitch"]);
  });

  it("gives the main column to the Facility when it ties for the highest headcount", () => {
    const students = [student("Ada", ATTIC), student("Ben", GYM), student("Cem", UNI), student("Deniz", FACILITY)];
    const { main, side } = arrangeRooms({ locations: LOCATIONS, students, query: "", compare });
    expect(main?.location.name).toBe("Facility");
    expect(names(side)).toEqual(["Uni", "Attic", "Gym"]);
  });

  it("breaks a tie for the main column in favour of Uni over custom locations", () => {
    const students = [student("Ada", ATTIC), student("Ben", UNI)];
    const { main, side } = arrangeRooms({ locations: LOCATIONS, students, query: "", compare });
    expect(main?.location.name).toBe("Uni");
    expect(names(side)).toEqual(["Attic"]);
  });

  it("orders side rooms by headcount descending, keeping base order on ties, and lists empty rooms apart", () => {
    const students = [
      student("Ada", PITCH),
      student("Ben", PITCH),
      student("Cem", PITCH),
      student("Deniz", ATTIC),
      student("Ece", FACILITY),
      student("Fatma", FACILITY),
      student("Gül", GYM),
    ];
    const { main, side, empty } = arrangeRooms({ locations: LOCATIONS, students, query: "", compare });
    expect(main?.location.name).toBe("Pitch");
    expect(names(side)).toEqual(["Facility", "Attic", "Gym"]);
    expect(names(empty)).toEqual(["Uni", "Zen garden"]);
  });

  it("sorts the students in a room by name", () => {
    const students = [student("Zeynep", GYM), student("Ada", GYM), student("Mert", GYM)];
    const { main } = arrangeRooms({ locations: LOCATIONS, students, query: "", compare });
    expect(main?.students.map((s) => s.name)).toEqual(["Ada", "Mert", "Zeynep"]);
  });

  it("keeps only rooms with a match while searching", () => {
    const students = [student("Şükrü", PITCH), student("Sukran", GYM), student("Ada", FACILITY)];
    const { main, side, empty, visible } = arrangeRooms({ locations: LOCATIONS, students, query: "suk", compare });
    expect(visible.map((s) => s.name)).toEqual(["Şükrü", "Sukran"]);
    expect(main?.location.name).toBe("Gym");
    expect(names(side)).toEqual(["Pitch"]);
    expect(empty).toEqual([]);
  });

  it("shows no room when nothing matches the search", () => {
    const students = [student("Ada", FACILITY)];
    const { main, side, empty, visible } = arrangeRooms({ locations: LOCATIONS, students, query: "zz", compare });
    expect(visible).toEqual([]);
    expect(main).toBeUndefined();
    expect(side).toEqual([]);
    expect(empty).toEqual([]);
  });

  it("reports a search only when the query has something to match", () => {
    const students = [student("Ada", FACILITY)];
    expect(arrangeRooms({ locations: LOCATIONS, students, query: "ad", compare }).searching).toBe(true);
    expect(arrangeRooms({ locations: LOCATIONS, students, query: "  ", compare }).searching).toBe(false);
    expect(arrangeRooms({ locations: LOCATIONS, students, query: "", compare }).searching).toBe(false);
  });

  it("puts students with no location in unplaced, and nowhere else", () => {
    const students = [student("Ada", null), student("Ben", FACILITY)];
    const { main, side, unplaced } = arrangeRooms({ locations: LOCATIONS, students, query: "", compare });
    expect(unplaced?.map((s) => s.name)).toEqual(["Ada"]);
    expect([main, ...side].flatMap((r) => r?.students.map((s) => s.name) ?? [])).toEqual(["Ben"]);
  });

  it("has no unplaced list when everyone has a location", () => {
    const { unplaced } = arrangeRooms({ locations: LOCATIONS, students: [student("Ada", GYM)], query: "", compare });
    expect(unplaced).toBeUndefined();
  });

  it("lists students in the Facility by default with a missing Uni plan apart, not in the Facility", () => {
    const students = [withoutUniPlan("Zeynep"), withoutUniPlan("Ada"), student("Ben", FACILITY, [], { byDefault: true })];
    const { main, noUniPlan } = arrangeRooms({ locations: LOCATIONS, students, query: "", compare });
    expect(main?.location.name).toBe("Facility");
    expect(main?.students.map((s) => s.name)).toEqual(["Ben"]);
    expect(noUniPlan.map((s) => s.name)).toEqual(["Ada", "Zeynep"]);
  });

  it("keeps a student with a missing Uni plan in their room when something else places them", () => {
    // An Exception at the Facility, or a Group plan at the Pitch: they are known to be there.
    const students = [
      student("Ada", FACILITY, [], { uniPlanMissing: true }),
      student("Ben", PITCH, [], { uniPlanMissing: true }),
    ];
    const { main, side, noUniPlan } = arrangeRooms({ locations: LOCATIONS, students, query: "", compare });
    expect([main, ...side].flatMap((r) => r?.students.map((s) => s.name) ?? [])).toEqual(["Ada", "Ben"]);
    expect(noUniPlan).toEqual([]);
  });

  describe("with a group selected", () => {
    it("places only the group's members, hiding everyone else from rooms, visible and unplaced", () => {
      const students = [
        student("Ada", GYM, [FOOTBALL]),
        student("Ben", GYM, [CHESS]),
        student("Cem", null, [FOOTBALL]),
        student("Deniz", null),
      ];
      const { main, side, unplaced, visible } = arrangeRooms({
        locations: LOCATIONS,
        students,
        query: "",
        groupId: FOOTBALL,
        compare,
      });
      expect(main?.location.name).toBe("Gym");
      expect(main?.students.map((s) => s.name)).toEqual(["Ada"]);
      expect(side).toEqual([]);
      expect(unplaced?.map((s) => s.name)).toEqual(["Cem"]);
      expect(visible.map((s) => s.name)).toEqual(["Ada", "Cem"]);
    });

    it("keeps every room, sending rooms without members to the empty list", () => {
      const students = [student("Ada", PITCH, [FOOTBALL]), student("Ben", GYM, [CHESS]), student("Cem", FACILITY)];
      const { main, side, empty } = arrangeRooms({
        locations: LOCATIONS,
        students,
        query: "",
        groupId: FOOTBALL,
        compare,
      });
      expect(main?.location.name).toBe("Pitch");
      expect(side).toEqual([]);
      expect(names(empty)).toEqual(["Facility", "Uni", "Attic", "Gym", "Zen garden"]);
      expect(empty.every((r) => r.students.length === 0)).toBe(true);
    });

    it("gives the main column and side order by the members' headcount, not everyone's", () => {
      const students = [
        // Facility is fullest overall, but holds only one member.
        student("Ada", FACILITY, [FOOTBALL]),
        student("Ben", FACILITY),
        student("Cem", FACILITY),
        student("Deniz", FACILITY),
        student("Ece", ZEN, [FOOTBALL]),
        student("Fatma", ZEN, [FOOTBALL]),
        student("Gül", ZEN, [FOOTBALL]),
        student("Hakan", ATTIC, [FOOTBALL]),
        student("Irmak", ATTIC, [FOOTBALL]),
        student("Jale", ATTIC),
        student("Kaan", ATTIC),
        student("Lale", ATTIC),
      ];
      const { main, side } = arrangeRooms({ locations: LOCATIONS, students, query: "", groupId: FOOTBALL, compare });
      expect(main?.location.name).toBe("Zen garden");
      expect(names(side)).toEqual(["Attic", "Facility"]);
      expect(side.map((r) => r.students.length)).toEqual([2, 1]);
    });

    it("combines with the search: only members matching the query, and rooms with no match hide", () => {
      const students = [
        student("Ada", PITCH, [FOOTBALL]),
        student("Adem", GYM),
        student("Ben", FACILITY, [FOOTBALL]),
        student("Adil", UNI, [FOOTBALL]),
      ];
      const { main, side, empty, visible, searching } = arrangeRooms({
        locations: LOCATIONS,
        students,
        query: "ad",
        groupId: FOOTBALL,
        compare,
      });
      expect(searching).toBe(true);
      expect(visible.map((s) => s.name)).toEqual(["Ada", "Adil"]);
      expect(main?.location.name).toBe("Uni");
      expect(names(side)).toEqual(["Pitch"]);
      expect(empty).toEqual([]);
    });

    it("shows every room empty when the group has no members, with none in the main column", () => {
      const students = [student("Ada", PITCH, [CHESS]), student("Ben", null)];
      const { main, side, empty, unplaced, visible } = arrangeRooms({
        locations: LOCATIONS,
        students,
        query: "",
        groupId: FOOTBALL,
        compare,
      });
      expect(visible).toEqual([]);
      expect(unplaced).toBeUndefined();
      expect(main).toBeUndefined();
      expect(side).toEqual([]);
      expect(names(empty)).toEqual(["Facility", "Uni", "Attic", "Gym", "Pitch", "Zen garden"]);
      expect(empty.every((r) => r.students.length === 0)).toBe(true);
    });

    it("shows a student in several groups once when either group is selected", () => {
      const students = [student("Ada", GYM, [CHESS, FOOTBALL]), student("Ben", GYM)];
      for (const groupId of [FOOTBALL, CHESS]) {
        const { main, visible } = arrangeRooms({ locations: LOCATIONS, students, query: "", groupId, compare });
        expect(visible.map((s) => s.name)).toEqual(["Ada"]);
        expect(main?.location.name).toBe("Gym");
        expect(main?.students.map((s) => s.name)).toEqual(["Ada"]);
      }
    });
  });

  describe("with a Club selected", () => {
    // Groups and Clubs share one id space; a student has at most one Group and any number of Clubs.
    const STUDY_HALL = 20;
    const DRAMA = 21;

    it("places only the Club's members wherever they are, keeping every room", () => {
      const students = [
        student("Ada", GYM, [STUDY_HALL, CHESS]),
        student("Ben", PITCH, [STUDY_HALL]),
        student("Cem", UNI, [CHESS, DRAMA]),
        student("Deniz", null, [CHESS]),
        student("Ece", FACILITY),
      ];
      const { main, side, empty, unplaced, visible } = arrangeRooms({
        locations: LOCATIONS,
        students,
        query: "",
        groupId: CHESS,
        compare,
      });
      expect(visible.map((s) => s.name)).toEqual(["Ada", "Cem", "Deniz"]);
      expect([main, ...side].map((r) => r?.location.name).sort()).toEqual(["Gym", "Uni"]);
      expect(unplaced?.map((s) => s.name)).toEqual(["Deniz"]);
      expect(names(empty)).toEqual(["Facility", "Attic", "Pitch", "Zen garden"]);
      expect(empty.every((r) => r.students.length === 0)).toBe(true);
    });

    it("leaves out members of the student's Group who are not in the Club", () => {
      const students = [student("Ada", GYM, [STUDY_HALL, CHESS]), student("Ben", GYM, [STUDY_HALL])];
      const { main, visible } = arrangeRooms({ locations: LOCATIONS, students, query: "", groupId: CHESS, compare });
      expect(visible.map((s) => s.name)).toEqual(["Ada"]);
      expect(main?.students.map((s) => s.name)).toEqual(["Ada"]);
    });

    it("shows every room empty when the Club has no members", () => {
      const students = [student("Ada", PITCH, [STUDY_HALL])];
      const { main, side, empty, visible } = arrangeRooms({
        locations: LOCATIONS,
        students,
        query: "",
        groupId: DRAMA,
        compare,
      });
      expect(visible).toEqual([]);
      expect(main).toBeUndefined();
      expect(side).toEqual([]);
      expect(names(empty)).toEqual(["Facility", "Uni", "Attic", "Gym", "Pitch", "Zen garden"]);
    });
  });
});

describe("countHeads", () => {
  it("counts the Facility, Uni and every other room as elsewhere", () => {
    const students = [
      student("Ada", FACILITY),
      student("Ben", FACILITY),
      student("Cem", UNI),
      student("Deniz", PITCH),
      student("Ece", GYM),
      student("Fil", ZEN),
    ];
    expect(countHeads({ locations: LOCATIONS, students, query: "", compare })).toEqual({
      facility: 2,
      uni: 1,
      elsewhere: 3,
      noUniPlan: 0,
      total: 6,
    });
  });

  it("counts students under No Uni plan apart, not as Facility", () => {
    const students = [student("Ada", FACILITY), withoutUniPlan("Ben"), withoutUniPlan("Cem")];
    const { facility, noUniPlan, total } = countHeads({ locations: LOCATIONS, students, query: "", compare });
    expect({ facility, noUniPlan, total }).toEqual({ facility: 1, noUniPlan: 2, total: 3 });
  });

  it("counts travelling students with Uni, as travel blocks are at the Uni location", () => {
    // On the way to Uni: placed in the Uni room, though not there yet.
    const students = [student("Ada", UNI), student("Ben", UNI)];
    expect(countHeads({ locations: LOCATIONS, students, query: "", compare }).uni).toBe(2);
  });

  it("counts students with no location as elsewhere, so the totals still add up", () => {
    const students = [student("Ada", null), student("Ben", UNI)];
    const { elsewhere, total } = countHeads({ locations: [UNI, PITCH], students, query: "", compare });
    expect({ elsewhere, total }).toEqual({ elsewhere: 1, total: 2 });
  });

  it("counts only the selected Group's members", () => {
    const students = [
      student("Ada", FACILITY, [FOOTBALL]),
      student("Ben", FACILITY, [CHESS]),
      student("Cem", UNI, [FOOTBALL]),
      student("Deniz", PITCH, [CHESS]),
      withoutUniPlan("Ece", [FOOTBALL]),
    ];
    expect(countHeads({ locations: LOCATIONS, students, query: "", groupId: FOOTBALL, compare })).toEqual({
      facility: 1,
      uni: 1,
      elsewhere: 0,
      noUniPlan: 1,
      total: 3,
    });
  });

  it("ignores the name search", () => {
    const students = [student("Ada", FACILITY), student("Ben", UNI), student("Cem", PITCH), withoutUniPlan("Deniz")];
    expect(countHeads({ locations: LOCATIONS, students, query: "ada", compare })).toEqual({
      facility: 1,
      uni: 1,
      elsewhere: 1,
      noUniPlan: 1,
      total: 4,
    });
  });

  it("adds up to the students after the Group filter", () => {
    const students = [
      student("Ada", FACILITY, [FOOTBALL]),
      student("Ben", GYM, [FOOTBALL]),
      student("Cem", ATTIC, [FOOTBALL]),
      student("Deniz", UNI, [CHESS]),
      student("Ece", null, [FOOTBALL]),
      withoutUniPlan("Fil", [FOOTBALL]),
    ];
    const args = { locations: LOCATIONS, students, query: "", groupId: FOOTBALL, compare };
    const { facility, uni, elsewhere, noUniPlan, total } = countHeads(args);
    expect(facility + uni + elsewhere + noUniPlan).toBe(total);
    expect(total).toBe(5);
  });

  it("counts zero everywhere on an empty board", () => {
    expect(countHeads({ locations: LOCATIONS, students: [], query: "", compare })).toEqual({
      facility: 0,
      uni: 0,
      elsewhere: 0,
      noUniPlan: 0,
      total: 0,
    });
  });
});

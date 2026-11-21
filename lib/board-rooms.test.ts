import { describe, expect, it } from "vitest";
import { arrangeRooms, type RoomLocation } from "@/lib/board-rooms";

const compare = new Intl.Collator("en").compare;

const FACILITY: RoomLocation = { id: 1, name: "Facility", kind: "internal", isFacility: true };
const UNI: RoomLocation = { id: 2, name: "Uni", kind: "external", isFacility: false };
const PITCH: RoomLocation = { id: 3, name: "Pitch", kind: "external", isFacility: false };
const GYM: RoomLocation = { id: 4, name: "Gym", kind: "internal", isFacility: false };
const ATTIC: RoomLocation = { id: 5, name: "Attic", kind: "internal", isFacility: false };
const LOCATIONS = [FACILITY, UNI, PITCH, GYM, ATTIC];

let nextId = 100;
const student = (name: string, location: RoomLocation | null) => ({
  id: nextId++,
  name,
  locationId: location?.id ?? null,
});

const names = (rooms: { location: RoomLocation }[]) => rooms.map((r) => r.location.name);

describe("arrangeRooms", () => {
  it("lists empty rooms external first, then internal, then the Facility, ties by name", () => {
    const { main, empty } = arrangeRooms({ locations: LOCATIONS, students: [], query: "", compare });
    // With nobody anywhere, the first room in base order takes the main column.
    expect(main?.location.name).toBe("Pitch");
    expect(names(empty)).toEqual(["Uni", "Attic", "Gym", "Facility"]);
  });

  it("gives the main column to the fullest room, whatever its place in base order", () => {
    const students = [student("Ada", FACILITY), student("Ben", FACILITY), student("Cem", PITCH)];
    const { main, side } = arrangeRooms({ locations: LOCATIONS, students, query: "", compare });
    expect(main?.location.name).toBe("Facility");
    expect(names(side)).toEqual(["Pitch"]);
  });

  it("breaks a tie for the main column in favour of the earlier room in base order", () => {
    const students = [student("Ada", FACILITY), student("Ben", GYM), student("Cem", UNI)];
    const { main, side } = arrangeRooms({ locations: LOCATIONS, students, query: "", compare });
    expect(main?.location.name).toBe("Uni");
    expect(names(side)).toEqual(["Gym", "Facility"]);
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
    expect(names(empty)).toEqual(["Uni"]);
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
    expect(main?.location.name).toBe("Pitch");
    expect(names(side)).toEqual(["Gym"]);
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
});

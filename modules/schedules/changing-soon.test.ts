import { describe, expect, it } from "vitest";
import { arrangeRooms } from "@/modules/schedules/board-rooms";
import { changingSoon } from "@/modules/schedules/changing-soon";

const compare = new Intl.Collator("en").compare;

const FACILITY = { id: 1, name: "Facility" };
const UNI = { id: 2, name: "Uni" };
const HALL = { id: 3, name: "Sports hall" };
const ATTIC = { id: 4, name: "Attic" };
const LOCATIONS = [FACILITY, UNI, HALL, ATTIC];

/** 15:00 Berlin (CET) on a Monday. */
const INSTANT = "2026-11-23T14:00:00.000Z";
/** The instant `minutes` after the shown one. */
const after = (minutes: number) => new Date(Date.parse(INSTANT) + minutes * 60_000).toISOString();

let nextId = 100;
const student = (name: string, next: { in: number; to: { id: number }; label: string } | null) => ({
  id: nextId++,
  name,
  next: next && { startsAt: after(next.in), locationId: next.to.id, block: { label: next.label } },
});

/** Each group as "startsAt destination · label: names", for compact assertions. */
const read = (groups: ReturnType<typeof changingSoon>) =>
  groups.map((g) => `${g.startsAt} ${g.destination} · ${g.label}: ${g.students.map((s) => s.name).join(", ")}`);

describe("changingSoon", () => {
  it("groups students changing at the same time to the same place under that block", () => {
    const students = [
      student("Ben", { in: 60, to: HALL, label: "Football" }),
      student("Ada", { in: 60, to: HALL, label: "Football" }),
    ];
    expect(read(changingSoon({ students, locations: LOCATIONS, instant: INSTANT, compare }))).toEqual([
      `${after(60)} Sports hall · Football: Ada, Ben`,
    ]);
  });

  it("includes a change exactly 60 minutes after the shown instant, but not one a minute later", () => {
    const students = [
      student("Ada", { in: 60, to: HALL, label: "Football" }),
      student("Ben", { in: 61, to: HALL, label: "Football" }),
      student("Cem", { in: 1, to: UNI, label: "To Uni" }),
    ];
    expect(read(changingSoon({ students, locations: LOCATIONS, instant: INSTANT, compare }))).toEqual([
      `${after(1)} Uni · To Uni: Cem`,
      `${after(60)} Sports hall · Football: Ada`,
    ]);
  });

  it("orders groups by start time, then destination name, then label", () => {
    const students = [
      student("Ada", { in: 30, to: UNI, label: "From Uni" }),
      student("Ben", { in: 30, to: ATTIC, label: "Rehearsal" }),
      student("Cem", { in: 15, to: HALL, label: "Football" }),
      student("Deniz", { in: 30, to: ATTIC, label: "Exam" }),
    ];
    expect(read(changingSoon({ students, locations: LOCATIONS, instant: INSTANT, compare }))).toEqual([
      `${after(15)} Sports hall · Football: Cem`,
      `${after(30)} Attic · Exam: Deniz`,
      `${after(30)} Attic · Rehearsal: Ben`,
      `${after(30)} Uni · From Uni: Ada`,
    ]);
  });

  it("sorts students and destinations with the given locale-aware comparer", () => {
    const CAY = { id: 7, name: "Çay bahçesi" };
    const DOKTOR = { id: 8, name: "Doktor" };
    const students = [
      student("Zeynep", { in: 10, to: DOKTOR, label: "Doktor" }),
      student("Şule", { in: 10, to: CAY, label: "Çay" }),
      student("Can", { in: 10, to: CAY, label: "Çay" }),
      student("Çiğdem", { in: 10, to: CAY, label: "Çay" }),
    ];
    const groups = changingSoon({
      students,
      locations: [CAY, DOKTOR],
      instant: INSTANT,
      compare: new Intl.Collator("tr").compare,
    });
    expect(read(groups)).toEqual([
      `${after(10)} Çay bahçesi · Çay: Can, Çiğdem, Şule`,
      `${after(10)} Doktor · Doktor: Zeynep`,
    ]);
  });

  it("leaves out tomorrow's changes, even within the hour", () => {
    // 23:30 Berlin (CET): 23:59 is still today, 00:15 is already tomorrow.
    const lateEvening = "2026-11-23T22:30:00.000Z";
    const students = [
      { id: 1, name: "Ada", next: { startsAt: "2026-11-23T23:15:00.000Z", locationId: UNI.id, block: { label: "To Uni" } } },
      { id: 2, name: "Ben", next: { startsAt: "2026-11-23T22:59:00.000Z", locationId: HALL.id, block: { label: "Football" } } },
    ];
    expect(read(changingSoon({ students, locations: LOCATIONS, instant: lateEvening, compare }))).toEqual([
      "2026-11-23T22:59:00.000Z Sports hall · Football: Ben",
    ]);
  });

  it("leaves out students with no next block, and returns nothing when nobody changes", () => {
    const students = [student("Ada", null), student("Ben", { in: 90, to: HALL, label: "Football" })];
    expect(changingSoon({ students, locations: LOCATIONS, instant: INSTANT, compare })).toEqual([]);
  });

  it("follows the shown instant: scrubbing later shows what changes in the hour after it", () => {
    const students = [student("Ada", { in: 30, to: HALL, label: "Football" }), student("Ben", { in: 100, to: UNI, label: "To Uni" })];
    expect(read(changingSoon({ students, locations: LOCATIONS, instant: after(45), compare }))).toEqual([
      `${after(100)} Uni · To Uni: Ben`,
    ]);
  });

  it("lists only the students the board shows after the Group filter and the search", () => {
    const FOOTBALL = 10;
    const boardStudent = (name: string, groupIds: number[]) => ({
      ...student(name, { in: 20, to: HALL, label: "Football" }),
      locationId: FACILITY.id,
      groupIds,
      byDefault: false,
      uniPlanMissing: false,
    });
    const students = [
      boardStudent("Ada", [FOOTBALL]),
      boardStudent("Adem", []),
      boardStudent("Ben", [FOOTBALL]),
    ];
    const { visible } = arrangeRooms({
      locations: LOCATIONS.map((l) => ({ ...l, role: null })),
      students,
      query: "ad",
      groupId: FOOTBALL,
      compare,
    });
    expect(read(changingSoon({ students: visible, locations: LOCATIONS, instant: INSTANT, compare }))).toEqual([
      `${after(20)} Sports hall · Football: Ada`,
    ]);
  });
});

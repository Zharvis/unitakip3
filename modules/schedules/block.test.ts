import { describe, expect, it } from "vitest";
import { blockDescriber, blockPhase } from "@/modules/schedules/block";

const FACILITY = { id: 1, name: "Facility", color: "#111" };
const UNI = { id: 2, name: "Uni", color: "#222" };
const PITCH = { id: 3, name: "Pitch", color: "#333" };
const FOOTBALL = { id: 10, name: "Football", color: "#f00" };
const CHESS = { id: 11, name: "Chess", color: "#0f0" };

// Groups and Clubs share one id space, so the describer gets them in one list.
// Travel labels come translated from the caller; here they're tagged so the test sees which one.
const t = (key: string) => `<${key}>`;
const describeBlock = blockDescriber({ locations: [FACILITY, UNI, PITCH], groups: [FOOTBALL, CHESS], t });
const row = (source: string, location_id: number, title: string | null = null, group_id: number | null = null) => ({
  source,
  location_id,
  title,
  group_id,
});

describe("describeBlock", () => {
  it("labels the default block by its location", () => {
    expect(describeBlock(row("default", FACILITY.id))).toEqual({
      source: "default",
      label: "Facility",
      detail: null,
      place: null,
      color: "#111",
      oneOff: false,
      club: false,
    });
  });

  it("labels a Uni plan block by its location, with the title as detail", () => {
    expect(describeBlock(row("uni_plan", UNI.id, "Maths"))).toMatchObject({ label: "Uni", detail: "Maths", place: null });
  });

  it("labels travel blocks To Uni / From Uni, at the Uni location", () => {
    expect(describeBlock(row("travel_to_uni", UNI.id))).toEqual({
      source: "travel_to_uni",
      label: "<board.toUni>",
      detail: null,
      place: { name: "Uni", color: "#222" },
      color: "#222",
      oneOff: false,
      club: false,
    });
    expect(describeBlock(row("travel_from_uni", UNI.id))).toMatchObject({ source: "travel_from_uni", label: "<board.fromUni>" });
  });

  it("labels a group block by the group's name, also without a title", () => {
    expect(describeBlock(row("group", PITCH.id, null, FOOTBALL.id))).toEqual({
      source: "group",
      label: "Football",
      detail: null,
      place: { name: "Pitch", color: "#333" },
      color: "#f00",
      oneOff: false,
      club: false,
    });
    expect(describeBlock(row("group", PITCH.id, "Training", FOOTBALL.id))).toMatchObject({
      label: "Football",
      detail: "Training",
    });
  });

  it("labels a Club block by the Club's name, coloured by the Club and marked as a Club", () => {
    expect(describeBlock(row("club", PITCH.id, null, CHESS.id))).toEqual({
      source: "club",
      label: "Chess",
      detail: null,
      place: { name: "Pitch", color: "#333" },
      color: "#0f0",
      oneOff: false,
      club: true,
    });
  });

  it("labels an Exception by its title and marks it one-off", () => {
    expect(describeBlock(row("exception", PITCH.id, "Match"))).toEqual({
      source: "exception",
      label: "Match",
      detail: null,
      place: { name: "Pitch", color: "#333" },
      color: "#333",
      oneOff: true,
      club: false,
    });
  });

  it("leaves out a detail or place that repeats the label", () => {
    expect(describeBlock(row("group", PITCH.id, "Football", FOOTBALL.id)).detail).toBeNull();
    expect(describeBlock(row("exception", PITCH.id, "Pitch")).place).toBeNull();
  });

  it("treats an empty title as none", () => {
    expect(describeBlock(row("exception", PITCH.id, ""))).toMatchObject({ label: "Pitch", detail: null, place: null });
  });

  it("falls back when the group or location is unknown (not readable)", () => {
    expect(describeBlock(row("group", PITCH.id, "Training", 99))).toMatchObject({ label: "Training", color: "#333" });
    expect(describeBlock(row("default", 99))).toMatchObject({ label: "", place: null, color: null });
  });

  it("rejects an unknown source", () => {
    expect(() => describeBlock(row("holiday", FACILITY.id))).toThrow(/Unknown block source/);
  });
});

describe("blockPhase", () => {
  const span = { startsAt: "2026-03-02T09:00:00Z", endsAt: "2026-03-02T10:30:00Z" };

  it.each([
    ["2026-03-02T08:59:59Z", "later"],
    ["2026-03-02T09:00:00Z", "now"],
    ["2026-03-02T10:29:59Z", "now"],
    ["2026-03-02T10:30:00Z", "past"],
    // 10:00Z: inside the block, though the string sorts after its end, so instants are compared.
    ["2026-03-02T11:00:00+01:00", "now"],
  ])("at %s is %s: now from the start up to, not including, the end", (at, phase) => {
    expect(blockPhase(span, at)).toBe(phase);
  });
});

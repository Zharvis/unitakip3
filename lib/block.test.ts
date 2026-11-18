import { describe, expect, it } from "vitest";
import { blockDescriber } from "@/lib/block";

const FACILITY = { id: 1, name: "Facility", color: "#111" };
const UNI = { id: 2, name: "Uni", color: "#222" };
const PITCH = { id: 3, name: "Pitch", color: "#333" };
const FOOTBALL = { id: 10, name: "Football", color: "#f00" };

const describeBlock = blockDescriber({ locations: [FACILITY, UNI, PITCH], groups: [FOOTBALL] });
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
    });
  });

  it("labels a Uni plan block by its location, with the title as detail", () => {
    expect(describeBlock(row("uni_plan", UNI.id, "Maths"))).toMatchObject({ label: "Uni", detail: "Maths", place: null });
    expect(describeBlock(row("uni_plan", UNI.id))).toMatchObject({ label: "Uni", detail: null });
  });

  it("labels a group block by the group's name, also without a title", () => {
    expect(describeBlock(row("group", PITCH.id, null, FOOTBALL.id))).toEqual({
      source: "group",
      label: "Football",
      detail: null,
      place: { name: "Pitch", color: "#333" },
      color: "#f00",
      oneOff: false,
    });
    expect(describeBlock(row("group", PITCH.id, "Training", FOOTBALL.id))).toMatchObject({
      label: "Football",
      detail: "Training",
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

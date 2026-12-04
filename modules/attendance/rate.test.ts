import { describe, expect, it } from "vitest";
import { average, band, byRate, rate, reportSort } from "./rate";

// Present 100%, absent 0%, late 75%, home Not counted.
const marks = [
  { id: 1, weight: 100 },
  { id: 2, weight: 0 },
  { id: 3, weight: 75 },
  { id: 4, weight: null },
];

describe("rate", () => {
  it("weighs each counted mark by its Mark weight", () => {
    // 2 present, 1 absent, 1 late: (200 + 0 + 75) / 4.
    expect(rate({ 1: 2, 2: 1, 3: 1 }, marks)).toEqual({ percent: 68.75, counted: 4 });
  });

  it("leaves Not counted marks out on both sides: 28 Roll calls with one home are a rate out of 27", () => {
    // 27 present, 1 home.
    expect(rate({ 1: 27, 4: 1 }, marks)).toEqual({ percent: 100, counted: 27 });
    // 26 present, 1 absent, 1 home: 2600 / 27.
    expect(rate({ 1: 26, 2: 1, 4: 1 }, marks)).toEqual({ percent: 2600 / 27, counted: 27 });
  });

  it("counts a 0% mark like absent", () => {
    const zero = [...marks, { id: 5, weight: 0 }];

    expect(rate({ 1: 1, 5: 1 }, zero)).toEqual(rate({ 1: 1, 2: 1 }, zero));
    expect(rate({ 1: 1, 5: 1 }, zero)).toEqual({ percent: 50, counted: 2 });
  });

  it("gives no rate when nothing is counted", () => {
    expect(rate({}, marks)).toBeNull();
    expect(rate({ 4: 3 }, marks)).toBeNull();
  });
});

describe("band", () => {
  const defaults = { lower: 75, upper: 90 };

  it("is green from the upper level and yellow from the lower level (defaults 75 and 90)", () => {
    expect(band(90, defaults)).toBe("green");
    expect(band(100, defaults)).toBe("green");
    expect(band(75, defaults)).toBe("yellow");
    expect(band(89.99, defaults)).toBe("yellow");
  });

  it("is red below the lower level, decided by the unrounded rate", () => {
    // 74.99 rounds to 75% on screen, but is still red.
    expect(band(74.99, defaults)).toBe("red");
    expect(band(0, defaults)).toBe("red");
  });

  it("follows custom levels", () => {
    const levels = { lower: 50, upper: 60 };
    expect(band(60, levels)).toBe("green");
    expect(band(59.9, levels)).toBe("yellow");
    expect(band(50, levels)).toBe("yellow");
    expect(band(49.9, levels)).toBe("red");
    expect(band(0, { lower: 0, upper: 5 })).toBe("yellow");
  });
});

describe("byRate", () => {
  const compare = (a: string, b: string) => a.localeCompare(b);
  const student = (name: string, r: number | null) => ({ name, rate: r === null ? null : { percent: r, counted: 10 } });
  const names = (students: { name: string }[]) => students.map((s) => s.name);

  it("orders students lowest rate first, students with no rate last", () => {
    const students = [student("Ada", 95), student("Ben", null), student("Cem", 60), student("Dee", 80)];

    expect(names(students.toSorted(byRate(compare)))).toEqual(["Cem", "Dee", "Ada", "Ben"]);
  });

  it("decides by the unrounded rate", () => {
    const students = [student("Ada", 74.6), student("Ben", 74.4)];

    expect(names(students.toSorted(byRate(compare)))).toEqual(["Ben", "Ada"]);
  });

  it("sorts equal rates, and students with no rate, by name", () => {
    const students = [student("Zoe", null), student("Eli", 80), student("Ada", null), student("Bo", 80)];

    expect(names(students.toSorted(byRate(compare)))).toEqual(["Bo", "Eli", "Ada", "Zoe"]);
  });
});

describe("reportSort", () => {
  it("sorts by rate only when the URL asks for it, by name otherwise", () => {
    expect(reportSort("rate")).toBe("rate");
    expect(reportSort(["rate", "name"])).toBe("rate");
    expect(reportSort("name")).toBe("name");
    expect(reportSort(undefined)).toBe("name");
    expect(reportSort("nonsense")).toBe("name");
  });
});

describe("average", () => {
  it("counts each student equally, however many Roll calls counted for them", () => {
    // 100% out of 30 and 50% out of 2 average to 75%, not to a per-Roll-call 96.875%.
    expect(average([{ percent: 100, counted: 30 }, { percent: 50, counted: 2 }])).toBe(75);
  });

  it("skips students with no rate", () => {
    expect(average([{ percent: 80, counted: 5 }, null, { percent: 60, counted: 3 }, null])).toBe(70);
  });

  it("is none when no student has a rate", () => {
    expect(average([null, null])).toBeNull();
    expect(average([])).toBeNull();
  });
});

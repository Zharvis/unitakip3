import { describe, expect, it } from "vitest";
import { byRate, rate, reportSort } from "./rate";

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
    expect(rate({ 1: 2, 2: 1, 3: 1 }, marks)).toEqual({ rate: 68.75, counted: 4 });
  });

  it("leaves Not counted marks out on both sides: 28 Roll calls with one home are a rate out of 27", () => {
    // 27 present, 1 home.
    expect(rate({ 1: 27, 4: 1 }, marks)).toEqual({ rate: 100, counted: 27 });
    // 26 present, 1 absent, 1 home: 2600 / 27.
    expect(rate({ 1: 26, 2: 1, 4: 1 }, marks)).toEqual({ rate: 2600 / 27, counted: 27 });
  });

  it("counts a 0% mark like absent", () => {
    const zero = [...marks, { id: 5, weight: 0 }];

    expect(rate({ 1: 1, 5: 1 }, zero)).toEqual(rate({ 1: 1, 2: 1 }, zero));
    expect(rate({ 1: 1, 5: 1 }, zero)).toEqual({ rate: 50, counted: 2 });
  });

  it("gives no rate when nothing is counted", () => {
    expect(rate({}, marks)).toBeNull();
    expect(rate({ 4: 3 }, marks)).toBeNull();
  });
});

describe("byRate", () => {
  const compare = (a: string, b: string) => a.localeCompare(b);
  const student = (name: string, r: number | null) => ({ name, rate: r === null ? null : { rate: r, counted: 10 } });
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

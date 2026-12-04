import { describe, expect, it } from "vitest";
import { band, rate } from "./rate";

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

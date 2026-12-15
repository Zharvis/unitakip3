import { describe, expect, test } from "vitest";
import { areaPath, linePath, runs } from "./week-chart-geometry";

describe("runs", () => {
  test("splits at nulls and keeps each value's index", () => {
    expect(runs([90, 80, null, 70, null, null, 60])).toEqual([
      [
        { index: 0, value: 90 },
        { index: 1, value: 80 },
      ],
      [{ index: 3, value: 70 }],
      [{ index: 6, value: 60 }],
    ]);
  });

  test("has no run without a value", () => {
    expect(runs([null, null])).toEqual([]);
  });
});

/** The y values a path's commands pass through or pull towards. */
const ys = (d: string) => [...d.matchAll(/-?[\d.]+,(-?[\d.]+)/g)].map((m) => Number(m[1]));

describe("linePath", () => {
  test("is a move alone for one point and a straight curve for two", () => {
    expect(linePath([{ x: 50, y: 10 }])).toBe("M50,10");
    expect(linePath([{ x: 0, y: 0 }, { x: 30, y: 30 }])).toBe("M0,0C10,10 20,20 30,30");
  });

  test("passes through every point and never pulls beyond the range of its points", () => {
    const points = [
      { x: 50, y: 0 },
      { x: 150, y: 100 },
      { x: 250, y: 100 },
      { x: 350, y: 0 },
    ];
    const d = linePath(points);
    for (const p of points) expect(d).toContain(`${p.x},${p.y}`);
    expect(Math.min(...ys(d))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys(d))).toBeLessThanOrEqual(100);
  });

  test("stays flat between equal values", () => {
    expect(linePath([{ x: 0, y: 20 }, { x: 30, y: 20 }, { x: 60, y: 50 }])).toMatch(/^M0,20C10,20 20,20 30,20/);
  });
});

test("areaPath closes the line down to the baseline", () => {
  expect(areaPath([{ x: 0, y: 0 }, { x: 30, y: 30 }], 100)).toBe("M0,0C10,10 20,20 30,30L30,100L0,100Z");
});

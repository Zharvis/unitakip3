import { describe, expect, test } from "vitest";
import { compareDutyOrder, groupByDutyArea, sortByDutyOrder } from "./duty-order";
import type { DutyType } from "./duty-types-validation";

const dutyType = (overrides: Partial<DutyType> & { id: number }): DutyType => ({
  name: `Duty ${overrides.id}`,
  code: `D${overrides.id}`,
  description: null,
  kind: "duty",
  areaId: 1,
  areaName: "General",
  areaPosition: 0,
  position: 0,
  retiredAt: null,
  ...overrides,
});

const ids = (list: readonly DutyType[]) => list.map((d) => d.id);

describe("canonical Duty order", () => {
  test("Duty area order beats Duty type order", () => {
    const kitchenLate = dutyType({ id: 1, areaId: 10, areaName: "Kitchen", areaPosition: 1, position: 9 });
    const hallwayEarly = dutyType({ id: 2, areaId: 20, areaName: "Hallway", areaPosition: 2, position: 1 });

    expect(compareDutyOrder(kitchenLate, hallwayEarly)).toBeLessThan(0);
    expect(ids(sortByDutyOrder([hallwayEarly, kitchenLate]))).toEqual([1, 2]);
  });

  test.each([
    {
      tiebreak: "Duty area id, when area position and name tie",
      first: { areaId: 10, position: 5 },
      second: { areaId: 20, position: 1 },
    },
    {
      tiebreak: "Duty type position, within one area",
      first: { position: 1, name: "Zebra", id: 9 },
      second: { position: 2, name: "Apple", id: 1 },
    },
    {
      tiebreak: "Duty type name the way the database collates it (case-insensitively first)",
      first: { name: "apple", id: 9 },
      second: { name: "Banana", id: 1 },
    },
    {
      tiebreak: "Duty area name the way the database collates it, ahead of Duty type position",
      first: { areaId: 20, areaName: "hallway", position: 5 },
      second: { areaId: 10, areaName: "Kitchen", position: 1 },
    },
    {
      tiebreak: "Duty type id, when everything else ties",
      first: { id: 1 },
      second: { id: 2 },
    },
  ])("breaks ties by $tiebreak", ({ first, second }) => {
    const a = dutyType({ id: 1, ...first });
    const b = dutyType({ id: 2, ...second });

    expect(compareDutyOrder(a, b)).toBeLessThan(0);
    expect(compareDutyOrder(b, a)).toBeGreaterThan(0);
    expect(sortByDutyOrder([b, a])).toEqual([a, b]);
  });

  test("puts Reps after every Duty area, in their own order", () => {
    const rep = (id: number, position: number) =>
      dutyType({ id, kind: "rep", areaId: null, areaName: null, areaPosition: null, position });
    const lateArea = dutyType({ id: 1, areaId: 90, areaName: "Zebra", areaPosition: 99, position: 99 });

    expect(ids(sortByDutyOrder([rep(4, 2), lateArea, rep(3, 1)]))).toEqual([1, 3, 4]);
  });

  test("sorts wrapped items through an accessor without mutating the input", () => {
    const rows = [
      { dutyType: dutyType({ id: 3, areaId: 20, areaPosition: 2, position: 1 }) },
      { dutyType: dutyType({ id: 1, areaId: 10, areaPosition: 1, position: 2 }) },
      { dutyType: dutyType({ id: 2, areaId: 10, areaPosition: 1, position: 1 }) },
    ];
    const before = [...rows];

    expect(sortByDutyOrder(rows, (row) => row.dutyType).map((row) => row.dutyType.id)).toEqual([2, 1, 3]);
    expect(rows).toEqual(before);
  });
});

describe("groupByDutyArea", () => {
  const kitchen = (id: number, position: number) =>
    dutyType({ id, areaId: 10, areaName: "Kitchen", areaPosition: 1, position });
  const hallway = (id: number, position: number) =>
    dutyType({ id, areaId: 20, areaName: "Hallway", areaPosition: 2, position });

  test("hides headers when only one Duty area has items", () => {
    const result = groupByDutyArea([kitchen(2, 2), kitchen(1, 1)], (item) => item);

    expect(result.showHeaders).toBe(false);
    expect(result.groups.map((g) => ({ areaId: g.areaId, areaName: g.areaName, ids: ids(g.items) }))).toEqual([
      { areaId: 10, areaName: "Kitchen", ids: [1, 2] },
    ]);
  });

  test("returns canonically ordered groups and items for input in any order", () => {
    const rows = [hallway(4, 1), kitchen(2, 2), hallway(3, 2), kitchen(1, 1)].map((d) => ({ row: d }));

    const result = groupByDutyArea(rows, (entry) => entry.row);

    expect(result.showHeaders).toBe(true);
    expect(
      result.groups.map((g) => ({ areaName: g.areaName, ids: g.items.map((entry) => entry.row.id) })),
    ).toEqual([
      { areaName: "Kitchen", ids: [1, 2] },
      { areaName: "Hallway", ids: [4, 3] },
    ]);
  });

  test("returns Reps as one final group with no Duty area", () => {
    const rep = dutyType({ id: 5, kind: "rep", areaId: null, areaName: null, areaPosition: null, position: 1 });

    const result = groupByDutyArea([rep, hallway(4, 1), kitchen(1, 1)], (item) => item);

    expect(result.groups.map((g) => ({ areaId: g.areaId, ids: ids(g.items) }))).toEqual([
      { areaId: 10, ids: [1] },
      { areaId: 20, ids: [4] },
      { areaId: null, ids: [5] },
    ]);
  });

  test("keeps the caller's order when asked to, so search ranking survives grouping", () => {
    // A search ranks Hallway's exact code match first: Hallway leads, Kitchen's items stay together.
    // With the caller's order kept, an area id and name are all grouping needs.
    const ranked = [hallway(4, 2), kitchen(2, 2), kitchen(1, 1), hallway(3, 1)];

    const result = groupByDutyArea(ranked, (d) => ({ areaId: d.areaId, areaName: d.areaName }), {
      preserveInputOrder: true,
    });

    expect(result).toEqual({
      groups: [
        { areaId: 20, areaName: "Hallway", items: [ranked[0], ranked[3]] },
        { areaId: 10, areaName: "Kitchen", items: [ranked[1], ranked[2]] },
      ],
      showHeaders: true,
    });
  });
});

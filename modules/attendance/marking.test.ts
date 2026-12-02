import { describe, expect, test } from "vitest";
import { markCode, nextMark, nextOtherMark, otherMarksButton, progress, suggestMarkCode } from "./marking";

const present = { id: 1, retiredAt: null };
const absent = { id: 2, retiredAt: null };
const late = { id: 7, retiredAt: "2026-01-01T00:00:00Z" };
const excused = { id: 3, retiredAt: null };
// In list order: present, absent, a retired one, excused.
const marks = [present, absent, late, excused];

describe("tap-to-cycle", () => {
  test("steps from unmarked over the active marks in list order, then back to unmarked", () => {
    const seen: (number | null)[] = [];
    let mark: number | null = null;
    for (let i = 0; i < 4; i++) seen.push((mark = nextMark(mark, marks)));
    expect(seen).toEqual([1, 2, 3, null]);
  });

  test("a retired mark steps on to the next active one", () => {
    expect(nextMark(7, marks)).toBe(3);
    expect(nextMark(7, [present, late])).toBeNull();
  });

  test("a mark no longer in the list starts over", () => {
    expect(nextMark(99, marks)).toBe(1);
  });

  test("with no active mark it stays unmarked", () => {
    expect(nextMark(null, [late])).toBeNull();
  });
});

describe("the other-marks button", () => {
  // In list order: present, absent, then the other marks (one retired).
  const p = { id: 1, key: "present" as const, retiredAt: null };
  const a = { id: 2, key: "absent" as const, retiredAt: null };
  const e = { id: 3, key: "excused" as const, retiredAt: null };
  const old = { id: 8, key: null, retiredAt: "2026-01-01T00:00:00Z" };
  const u = { id: 5, key: null, retiredAt: null };
  const kr = { id: 6, key: null, retiredAt: null };
  const list = [p, a, e, old, u, kr];

  test("from unmarked, present or absent, a tap gives the first active other mark", () => {
    expect(nextOtherMark(null, list)).toBe(3);
    expect(nextOtherMark(1, list)).toBe(3);
    expect(nextOtherMark(2, list)).toBe(3);
  });

  test("each further tap gives the next active other mark, skipping retired ones, then unmarked", () => {
    const seen: (number | null)[] = [];
    let mark: number | null = 1;
    for (let i = 0; i < 5; i++) seen.push((mark = nextOtherMark(mark, list)));
    expect(seen).toEqual([3, 5, 6, null, 3]);
  });

  test("from a retired mark, a tap gives the first active other mark after it, or unmarked after the last", () => {
    expect(nextOtherMark(8, list)).toBe(5);
    expect(nextOtherMark(8, [p, a, e, old])).toBeNull();
  });

  test("never gives present or absent, even with no active other mark", () => {
    expect(nextOtherMark(null, [p, a, old])).toBeNull();
    expect(nextOtherMark(1, [p, a])).toBeNull();
  });

  test("shows the other mark the row has, pressed, a retired one included", () => {
    expect(otherMarksButton(5, list)).toEqual({ mark: u, on: true });
    expect(otherMarksButton(8, list)).toEqual({ mark: old, on: true });
  });

  test("otherwise shows the first active other mark, not pressed", () => {
    expect(otherMarksButton(null, list)).toEqual({ mark: e, on: false });
    expect(otherMarksButton(1, list)).toEqual({ mark: e, on: false });
    expect(otherMarksButton(2, list)).toEqual({ mark: e, on: false });
    expect(otherMarksButton(99, list)).toEqual({ mark: e, on: false });
    expect(otherMarksButton(null, [p, a, old, u])).toEqual({ mark: u, on: false });
  });

  test("shows nothing when there is no active other mark and the row has none", () => {
    expect(otherMarksButton(null, [p, a, old])).toEqual({ mark: null, on: false });
  });
});

describe("progress", () => {
  test("counts the marked and unmarked students and each mark, in list order", () => {
    const rows = [{ markId: 2 }, { markId: null }, { markId: 1 }, { markId: 2 }, { markId: 7 }];

    expect(progress(rows, marks)).toEqual({
      total: 5,
      marked: 4,
      unmarked: 1,
      perMark: [
        { markId: 1, count: 1 },
        { markId: 2, count: 2 },
        { markId: 7, count: 1 },
      ],
    });
  });

  test("an empty Roll call has nothing marked", () => {
    expect(progress([], marks)).toEqual({ total: 0, marked: 0, unmarked: 0, perMark: [] });
  });
});

describe("suggesting a mark's code", () => {
  test("is the name's first letter, lowercased", () => {
    expect(suggestMarkCode("Uni", [])).toBe("u");
    expect(suggestMarkCode("  Sick", ["p", "a", "e"])).toBe("s");
    expect(suggestMarkCode("Çarşı", [])).toBe("ç");
  });

  test("when that's taken, the first two letters, or the initials of a two-word name", () => {
    expect(suggestMarkCode("Sick", ["s"])).toBe("si");
    expect(suggestMarkCode("Kranken Raum", ["k"])).toBe("kr");
    expect(suggestMarkCode("Late arrival", ["l"])).toBe("la");
  });

  test("is nothing when both are taken or the name has no letters", () => {
    expect(suggestMarkCode("Sick", ["s", "si"])).toBe("");
    expect(suggestMarkCode("X", ["x"])).toBe("");
    expect(suggestMarkCode("", [])).toBe("");
    expect(suggestMarkCode(" -- ", [])).toBe("");
  });

  test("skips characters a code can't have", () => {
    expect(suggestMarkCode("½ day", [])).toBe("d");
  });

  test("compares taken codes ignoring case", () => {
    expect(suggestMarkCode("Sick", ["S"])).toBe("si");
    expect(suggestMarkCode("Sick", ["S", "SI"])).toBe("");
  });
});

describe("a mark's code", () => {
  test("is 1–2 letters or digits, trimmed and lowercased", () => {
    expect(markCode(" P ")).toBe("p");
    expect(markCode("Kr")).toBe("kr");
    expect(markCode("2")).toBe("2");
    expect(markCode("ÇŞ")).toBe("çş");
    expect(markCode("٢")).toBe("٢");
  });

  test("counts characters, not UTF-16 units", () => {
    expect(markCode("𠀀𠀁")).toBe("𠀀𠀁");
    expect(markCode("𠀀𠀁𠀂")).toBeNull();
  });

  test("is stored composed, so a look-alike spelling is the same code", () => {
    expect(markCode("e\u0301")).toBe("\u00e9");
    expect(markCode("\u1f71")).toBe("\u03ac");
    expect(markCode("\u1100\u1161")).toBe("\uac00");
  });

  test("refuses anything else", () => {
    for (const bad of ["", "  ", "abc", "a b", "a-", "!", "²", "½", "ⅻ", "İ"]) expect(markCode(bad)).toBeNull();
  });
});

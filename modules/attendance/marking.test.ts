import { describe, expect, test } from "vitest";
import { heldOtherMark, markCode, nameTapMark, nextMark, nextUnmarked, progress, suggestMarkCode } from "./marking";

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
});

describe("tapping a student's name", () => {
  // In list order: present, absent, then the other marks (one retired).
  const p = { id: 1, key: "present" as const, retiredAt: null };
  const a = { id: 2, key: "absent" as const, retiredAt: null };
  const e = { id: 3, key: "excused" as const, retiredAt: null };
  const old = { id: 8, key: null, retiredAt: "2026-01-01T00:00:00Z" };
  const u = { id: 5, key: null, retiredAt: null };
  const list = [p, a, e, old, u];

  test("cycles present, absent, unmarked, present, never giving another mark", () => {
    const seen: (number | null)[] = [];
    let mark: number | null = null;
    for (let i = 0; i < 4; i++) seen.push((mark = nameTapMark(mark, list)));
    expect(seen).toEqual([1, 2, null, 1]);
  });

  test.each([e.id, old.id, u.id, 99])("from another mark (%s), gives present", (current) => {
    expect(nameTapMark(current, list)).toBe(1);
  });
});

describe("the other-marks button", () => {
  const p = { id: 1, key: "present" as const, retiredAt: null };
  const a = { id: 2, key: "absent" as const, retiredAt: null };
  const e = { id: 3, key: "excused" as const, retiredAt: null };
  const old = { id: 8, key: null, retiredAt: "2026-01-01T00:00:00Z" };
  const list = [p, a, e, old];

  test("holds the other mark the row has, a retired one included", () => {
    expect(heldOtherMark(3, list)).toBe(e);
    expect(heldOtherMark(8, list)).toBe(old);
  });

  test.each([null, 1, 2])("holds nothing when the row is unmarked, present or absent (%s)", (current) => {
    expect(heldOtherMark(current, list)).toBeNull();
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
});

describe("the next unmarked student", () => {
  const rows = [
    { studentId: 1, markId: null },
    { studentId: 2, markId: 1 },
    { studentId: 3, markId: null },
    { studentId: 4, markId: 2 },
  ];

  test("with no student in focus, is the first unmarked one in list order", () => {
    expect(nextUnmarked(rows, null)).toBe(1);
  });

  test("is the first unmarked one after the student in focus", () => {
    expect(nextUnmarked(rows, 1)).toBe(3);
    expect(nextUnmarked(rows, 2)).toBe(3);
  });

  test("wraps around to the start of the list", () => {
    expect(nextUnmarked(rows, 3)).toBe(1);
    expect(nextUnmarked(rows, 4)).toBe(1);
  });

  test("is the student in focus when they are the only unmarked one", () => {
    expect(nextUnmarked([{ studentId: 1, markId: 1 }, { studentId: 2, markId: null }], 2)).toBe(2);
  });

  test("a student no longer in the list counts as no focus", () => {
    expect(nextUnmarked(rows, 99)).toBe(1);
  });

  test("is null when every student is marked", () => {
    expect(nextUnmarked([{ studentId: 1, markId: 1 }], null)).toBeNull();
    expect(nextUnmarked([], null)).toBeNull();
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
    expect(suggestMarkCode("Sick room", ["s"])).toBe("sr");
  });

  test("is nothing when both are taken or the name has no letters", () => {
    expect(suggestMarkCode("Sick", ["s", "si"])).toBe("");
    expect(suggestMarkCode("X", ["x"])).toBe("");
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

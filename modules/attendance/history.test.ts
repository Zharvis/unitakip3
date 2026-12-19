import { describe, expect, it } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import de from "@/locales/de/messages.json";
import en from "@/locales/en/messages.json";
import tr from "@/locales/tr/messages.json";
import { dayHeading, historyPage, markTotals, notPresentOnly, weekHeading, weeksOf } from "./history";

const i18nOf = (code: "en" | "de" | "tr", messages: typeof en) =>
  createI18n({ ...localeSettings(code), dateFormat: "DD.MM.YYYY" }, messages);

// Facility time is Europe/Berlin (UTC+1 in December).
const at = (local: string) => new Date(`${local}+01:00`).toISOString();
const rc = (id: number, local: string) => ({ id, startedAt: at(local) });

describe("weeksOf", () => {
  it("groups newest-first items into Monday-aligned weeks of facility days, newest first", () => {
    const items = [
      rc(1, "2026-12-18T09:00"),
      rc(2, "2026-12-18T00:30"),
      rc(3, "2026-12-14T08:00"),
      rc(4, "2026-12-13T23:30"),
      rc(5, "2026-12-01T10:00"),
    ];
    expect(
      weeksOf(items).map((w) => ({
        from: w.from,
        to: w.to,
        days: w.days.map((d) => ({ day: d.day, ids: d.items.map((i) => i.id) })),
      })),
    ).toEqual([
      {
        from: "2026-12-14",
        to: "2026-12-20",
        days: [
          { day: "2026-12-18", ids: [1, 2] },
          { day: "2026-12-14", ids: [3] },
        ],
      },
      { from: "2026-12-07", to: "2026-12-13", days: [{ day: "2026-12-13", ids: [4] }] },
      { from: "2026-11-30", to: "2026-12-06", days: [{ day: "2026-12-01", ids: [5] }] },
    ]);
  });

  it("is empty without items", () => {
    expect(weeksOf([])).toEqual([]);
  });
});

describe("headings", () => {
  const today = "2026-12-18";

  it.each([
    ["tr", tr, ["Bugün", "Dün", "Pazartesi"]],
    ["en", en, ["Today", "Yesterday", "Monday"]],
    ["de", de, ["Heute", "Gestern", "Montag"]],
  ] as const)("labels days today, yesterday or by weekday in %s", (code, messages, expected) => {
    const i18n = i18nOf(code, messages);
    expect(["2026-12-18", "2026-12-17", "2026-12-14"].map((d) => dayHeading(i18n, d, today))).toEqual(expected);
  });

  it.each([
    ["tr", tr, ["Bu hafta", "Geçen hafta", "30.11.2026 – 06.12.2026"]],
    ["en", en, ["This week", "Last week", "30.11.2026 – 06.12.2026"]],
  ] as const)("names this and last week, else spells out the week's days, in %s", (code, messages, expected) => {
    const i18n = i18nOf(code, messages);
    expect(
      [
        { from: "2026-12-14", to: "2026-12-20" },
        { from: "2026-12-07", to: "2026-12-13" },
        { from: "2026-11-30", to: "2026-12-06" },
      ].map((w) => weekHeading(i18n, w, today).label),
    ).toEqual(expected);
  });
});

describe("markTotals", () => {
  const present = { id: 1, key: "present" as const, name: "Var", code: "V", color: "#0a0" };
  const absent = { id: 2, key: "absent" as const, name: "Yok", code: "Y", color: "#a00" };
  const late = { id: 5, key: null, name: "Geç", code: "G", color: "#aa0" };

  it("counts each mark of the saved Roll calls in list order, and the unmarked apart", () => {
    const saved = [late, absent, present, late, null, present, late].map((mark) => ({ status: "saved" as const, mark }));
    const open = [absent, null].map((mark) => ({ status: "open" as const, mark }));
    // Late sits before Yok in the list, though its id is higher.
    expect(markTotals([...saved, ...open], [present, late, absent])).toEqual({
      marks: [
        { mark: present, count: 2 },
        { mark: late, count: 3 },
        { mark: absent, count: 1 },
      ],
      unmarked: 1,
    });
  });

  it("keeps only marks other than present for the not-present filter", () => {
    const rows = [present, absent, null, late].map((mark, id) => ({ id, mark }));
    expect(notPresentOnly(rows).map((r) => r.id)).toEqual([1, 3]);
  });
});

describe("historyPage", () => {
  const items = Array.from({ length: 7 }, (_, i) => i);

  it.each([
    [undefined, 3, { shown: [0, 1, 2], next: 6 }],
    ["6", 3, { shown: [0, 1, 2, 3, 4, 5], next: 9 }],
    ["9", 3, { shown: items, next: null }],
    ["junk", 3, { shown: [0, 1, 2], next: 6 }],
  ])("shows the first ?count=%s (page %i), with the count of the next page while more remain", (count, size, expected) => {
    expect(historyPage(items, count, size)).toEqual(expected);
  });
});

import { describe, expect, it } from "vitest";
import {
  SEARCH_INDEX_MAX_AGE_MS,
  completionHint,
  foldForSearch,
  searchAll,
  searchIndexStale,
  emptyQueryGroups,
  rememberRecent,
  type SearchEntry,
} from "./search";

const matches = (name: string, query: string) => foldForSearch(name).includes(foldForSearch(query));

describe("foldForSearch", () => {
  it("ignores Turkish letters typed without accents", () => {
    expect(matches("Şükrü Öztürk", "sukru ozturk")).toBe(true);
    expect(matches("Çağla Güneş", "cagla gunes")).toBe(true);
  });

  it("treats dotted and dotless i alike", () => {
    expect(matches("Ivan Petrov", "ivan")).toBe(true);
    expect(matches("Işık Yılmaz", "isik yilmaz")).toBe(true);
    expect(matches("İlker", "ilker")).toBe(true);
    expect(matches("ilker", "İLKER")).toBe(true);
  });

  it("still matches when the query keeps the accents", () => {
    expect(matches("Sukru Ozturk", "Şükrü")).toBe(true);
  });

  it("ignores case and extra spaces", () => {
    expect(matches("Ana  María", " ana maria ")).toBe(true);
  });

  it("does not match unrelated names", () => {
    expect(matches("Ivan Petrov", "ivo")).toBe(false);
  });
});

describe("completionHint", () => {
  it.each([
    ["ka", "Kaan Arslan", "an Arslan"],
    ["sukru", "Şükrü Öztürk", " Öztürk"],
  ])("continues the name after what was typed (%s → %s)", (query, name, hint) => {
    expect(completionHint(query, name)).toBe(hint);
  });

  it("gives no hint when the name doesn't start with what was typed", () => {
    expect(completionHint("arslan", "Kaan Arslan")).toBeNull();
  });

  it("never completes what was typed into a page title (a name typed as 'Can' isn't 'Canlı pano')", () => {
    expect(completionHint("Can", "Canlı pano", "page")).toBeNull();
  });
});

describe("searchAll", () => {
  const entries: SearchEntry[] = [
    { kind: "student", key: "s1", name: "Kaan Arslan", href: "/students/s1" },
    { kind: "student", key: "s2", name: "Arda Yıldız", href: "/students/s2" },
    { kind: "group", key: "g1", name: "Barn Owls", href: "/groups/g1" },
    { kind: "club", key: "c1", name: "Art club", href: "/clubs/c1" },
    { kind: "page", key: "/exceptions", name: "Exceptions", href: "/exceptions" },
    { kind: "page", key: "/duties/archive", name: "Archive", href: "/duties/archive" },
  ];
  const names = (query: string) => searchAll(entries, query).map((g) => [g.kind, g.items.map((i) => i.name)]);

  it("finds nothing for an empty query", () => {
    expect(searchAll(entries, "  ")).toEqual([]);
  });

  it("groups by kind, each ranked best first", () => {
    expect(names("ar")).toEqual([
      ["student", ["Arda Yıldız", "Kaan Arslan"]],
      ["club", ["Art club"]],
      ["page", ["Archive"]],
      ["group", ["Barn Owls"]],
    ]);
  });

  it("puts the kind with the best match first, then the fixed order", () => {
    expect(names("exc")).toEqual([["page", ["Exceptions"]]]);
    expect(names("owl")[0]).toEqual(["group", ["Barn Owls"]]);
  });

  it("folds case and accents", () => {
    expect(names("YILDIZ")).toEqual([["student", ["Arda Yıldız"]]]);
  });

  it("finds a page by its keywords, after the pages whose name matches", () => {
    const pages: SearchEntry[] = [
      { kind: "page", key: "/duties", name: "Active plan", href: "/duties", keywords: ["Duty plan"] },
      { kind: "page", key: "/duties/archive", name: "Duty archive", href: "/duties/archive" },
    ];

    expect(searchAll(pages, "duty")[0].items.map((i) => i.name)).toEqual(["Duty archive", "Active plan"]);
    expect(searchAll(pages, "DUTY PLAN")[0].items.map((i) => i.name)).toEqual(["Active plan"]);
  });

  it("caps each kind", () => {
    const many = Array.from({ length: 9 }, (_, i): SearchEntry => ({
      kind: "page",
      key: `p${i}`,
      name: `Page ${i}`,
      href: `/p${i}`,
    }));
    expect(searchAll(many, "page", 4)[0].items).toHaveLength(4);
  });
});

describe("searchIndexStale", () => {
  const session = {};
  const at = 1_000_000;

  it.each([
    ["never loaded", null, at, session, true],
    ["loaded just now", { at, session }, at, session, false],
    ["loaded a moment under the max age ago", { at, session }, at + SEARCH_INDEX_MAX_AGE_MS - 1, session, false],
    ["loaded the max age ago", { at, session }, at + SEARCH_INDEX_MAX_AGE_MS, session, true],
    ["loaded before the server rendered the shell again", { at, session }, at, {}, true],
  ])("%s", (_name, loaded, now, current, stale) => {
    expect(searchIndexStale(loaded, now, current)).toBe(stale);
  });
});

describe("rememberRecent", () => {
  it.each([
    { recent: [], id: "page:/board", expected: ["page:/board"] },
    { recent: ["student:s1", "page:/board"], id: "page:/board", expected: ["page:/board", "student:s1"] },
    { recent: ["a", "b", "c"], id: "d", max: 3, expected: ["d", "a", "b"] },
  ])("puts $id first, once, keeping at most max", ({ recent, id, max, expected }) => {
    expect(rememberRecent(recent, id, max)).toEqual(expected);
  });
});

describe("emptyQueryGroups", () => {
  const entries: SearchEntry[] = [
    { kind: "student", key: "s1", name: "Kaan Arslan", href: "/students/s1" },
    { kind: "page", key: "/home", name: "Home", href: "/home" },
    { kind: "page", key: "/board", name: "Live board", href: "/board" },
    { kind: "page", key: "/inbox", name: "Inbox", href: "/inbox" },
  ];
  const names = (recent: string[], limit?: number) =>
    emptyQueryGroups(entries, recent, limit).map((g) => [g.id, g.items.map((i) => i.name)]);

  it("suggests the first pages when nothing was opened yet", () => {
    expect(names([], 2)).toEqual([["suggested", ["Home", "Live board"]]]);
  });

  it("lists what was opened last, still there, then suggests the other pages", () => {
    expect(names(["page:/board", "student:gone", "student:s1"])).toEqual([
      ["recent", ["Live board", "Kaan Arslan"]],
      ["suggested", ["Home", "Inbox"]],
    ]);
  });
});

import { describe, expect, it } from "vitest";
import { completionHint, foldForSearch, rankSuggestions, searchAll, type SearchEntry } from "./search";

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

describe("rankSuggestions", () => {
  const ana = { id: 1, name: "Ana Kaya" };
  const hakan = { id: 2, name: "Hakan Demir" };
  const kaan = { id: 3, name: "Kaan Arslan" };
  const ivan = { id: 4, name: "Ivan Petrov" };

  it("puts names that start with the query before names that only contain it", () => {
    expect(rankSuggestions([hakan, ana, kaan, ivan], "ka").map((s) => s.id)).toEqual([3, 1, 2]);
  });

  it("suggests no one before anything is typed", () => {
    expect(rankSuggestions([hakan, ana], "  ")).toEqual([]);
  });

  it("keeps only the best few", () => {
    expect(rankSuggestions([hakan, ana, kaan, ivan], "a", 2).map((s) => s.id)).toEqual([1, 3]);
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

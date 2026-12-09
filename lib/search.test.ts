import { describe, expect, it } from "vitest";
import { completionHint, foldForSearch, rankSuggestions, searchKey } from "./search";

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

describe("searchKey", () => {
  it.each([
    ["ArrowDown", 0, 1],
    ["ArrowDown", 2, 0],
    ["ArrowUp", 0, 2],
    ["ArrowUp", 2, 1],
  ])("%s from suggestion %i highlights %i of three", (key, highlight, next) => {
    expect(searchKey(key, { highlight, count: 3 })).toEqual({ type: "move", highlight: next });
  });

  it("fills in, opens or dismisses the highlighted student", () => {
    const at = { highlight: 1, count: 3 };
    expect({
      Tab: searchKey("Tab", at),
      Enter: searchKey("Enter", at),
      Escape: searchKey("Escape", at),
    }).toEqual({
      Tab: { type: "fill", index: 1 },
      Enter: { type: "open", index: 1 },
      Escape: { type: "close" },
    });
  });

  it.each(["ArrowDown", "ArrowUp", "Tab", "Enter", "Escape"])("leaves %s to the browser with no suggestions", (key) => {
    expect(searchKey(key, { highlight: 0, count: 0 })).toBeNull();
  });

  it("lets Tab move on once the highlighted name is filled in", () => {
    expect(searchKey("Tab", { highlight: 0, count: 1, filled: true })).toBeNull();
  });
});

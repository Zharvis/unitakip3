import { describe, expect, it } from "vitest";
import { foldForSearch } from "./search";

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

import { describe, expect, it } from "vitest";
import { parsePartners } from "./my-duties-model";

describe("parsePartners", () => {
  it("maps valid snake_case partner entries and strips any unexpected properties", () => {
    const raw = [
      { first_name: "Ben", last_name: "Parker", id: 99, email: "ben@example.com" },
      { first_name: "Cem", last_name: "Yılmaz" },
    ];
    expect(parsePartners(raw)).toEqual([
      { firstName: "Ben", lastName: "Parker" },
      { firstName: "Cem", lastName: "Yılmaz" },
    ]);
  });

  it("returns an empty array for non-arrays or malformed entries", () => {
    expect(parsePartners(null)).toEqual([]);
    expect(parsePartners(undefined)).toEqual([]);
    expect(parsePartners("bad")).toEqual([]);
    expect(parsePartners([null, 42, { first_name: "OnlyFirst" }, { first_name: "Ada", last_name: "Lovelace" }])).toEqual([
      { firstName: "Ada", lastName: "Lovelace" },
    ]);
  });
});

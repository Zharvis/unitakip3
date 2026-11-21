import { describe, expect, it } from "vitest";
import { suggestStudentLinks, type MatchAccount } from "./account-match";

const students = [
  { id: 1, first: "Elif", last: "Kaya" },
  { id: 2, first: "Mehmet", last: "Kaya" },
  { id: 3, first: "Işık", last: "Yılmaz" },
  { id: 4, first: "Can", last: "Arslan" },
];
const account = (id: string, fullName: string | null, email: string): MatchAccount => ({ id, fullName, email });

describe("suggestStudentLinks", () => {
  it("matches a Google name to the Student, ignoring accents, case and word order", () => {
    const got = suggestStudentLinks([account("a", "ISIK YILMAZ", "x@gmail.com"), account("b", "Kaya Elif", "y@gmail.com")], students);
    expect(got.get("a")).toBe(3);
    expect(got.get("b")).toBe(1);
  });

  it("matches an email that spells first and last name, with digits and dots", () => {
    const got = suggestStudentLinks([account("a", null, "mehmet.kaya.2007@gmail.com"), account("b", "", "arslan_can@okul.edu.tr")], students);
    expect(got.get("a")).toBe(2);
    expect(got.get("b")).toBe(4);
  });

  it("does not guess from a surname alone", () => {
    expect(suggestStudentLinks([account("a", "Ahmet Kaya", "ahmet.kaya@gmail.com")], students).size).toBe(0);
  });

  it("drops a Student two accounts both match", () => {
    const got = suggestStudentLinks([account("a", "Elif Kaya", "e1@gmail.com"), account("b", null, "elifkaya@gmail.com")], students);
    expect(got.size).toBe(0);
  });

  it("drops an account that matches two Students", () => {
    const twins = [...students, { id: 5, first: "Elif", last: "Kaya" }];
    expect(suggestStudentLinks([account("a", "Elif Kaya", "x@gmail.com")], twins).size).toBe(0);
  });
});

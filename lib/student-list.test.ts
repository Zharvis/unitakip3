import { describe, expect, test } from "vitest";
import { MAX_BULK_STUDENTS, nameKey, parseStudentList } from "@/lib/student-list";

describe("nameKey", () => {
  test("normalizes case and internal/surrounding whitespace", () => {
    expect(nameKey("  Ada  ", "  Lovelace ")).toBe(nameKey("ada", "LOVELACE"));
    expect(nameKey("Mary   Jane", "Watson")).toBe(nameKey("mary jane", "watson"));
    expect(nameKey("Ada", "Lovelace")).not.toBe(nameKey("Ada Love", "lace"));
  });
});

describe("parseStudentList", () => {
  test("parses tab-separated, comma-separated, and space-separated lines", () => {
    const input = [
      "Ada\tLovelace\tExtra Column",
      "Turing, Alan",
      "Grace Murray Hopper",
      "  Mary   Jane\t  Watson  ",
    ].join("\n");

    expect(parseStudentList(input)).toEqual({
      students: [
        { line: 1, first_name: "Ada", last_name: "Lovelace" },
        { line: 2, first_name: "Alan", last_name: "Turing" },
        { line: 3, first_name: "Grace Murray", last_name: "Hopper" },
        { line: 4, first_name: "Mary Jane", last_name: "Watson" },
      ],
      invalid: [],
      repeated: [],
    });
  });

  test("skips blank lines, handles CRLF, and strips common list markers", () => {
    const input = "\r\n1. Ada Lovelace\r\n2) Alan Turing\r\n- Grace Hopper\r\n* Katherine Johnson\r\n• Tim Berners-Lee\r\n\r\n";

    expect(parseStudentList(input)).toEqual({
      students: [
        { line: 2, first_name: "Ada", last_name: "Lovelace" },
        { line: 3, first_name: "Alan", last_name: "Turing" },
        { line: 4, first_name: "Grace", last_name: "Hopper" },
        { line: 5, first_name: "Katherine", last_name: "Johnson" },
        { line: 6, first_name: "Tim", last_name: "Berners-Lee" },
      ],
      invalid: [],
      repeated: [],
    });
  });

  test("records 1-based line numbers for unreadable lines", () => {
    const input = [
      "Ada Lovelace",
      "Singleword",
      "OnlyOneTabCell\t   ",
      "Last, First, Extra",
      "MissingFirst, ",
      ", MissingLast",
    ].join("\n");

    expect(parseStudentList(input)).toEqual({
      students: [{ line: 1, first_name: "Ada", last_name: "Lovelace" }],
      invalid: [2, 3, 4, 5, 6],
      repeated: [],
    });
  });

  test("deduplicates repeated names case- and whitespace-insensitively across formats", () => {
    const input = [
      "Ada Lovelace",
      "Lovelace,   ada",
      "ADA\tLOVELACE",
      "Alan Turing",
      "  alan   turing ",
    ].join("\n");

    expect(parseStudentList(input)).toEqual({
      students: [
        { line: 1, first_name: "Ada", last_name: "Lovelace" },
        { line: 4, first_name: "Alan", last_name: "Turing" },
      ],
      invalid: [],
      repeated: [2, 3, 5],
    });
  });

  test("returns empty collections for blank input and exports the bulk cap", () => {
    expect(parseStudentList("   \n\t\n")).toEqual({
      students: [],
      invalid: [],
      repeated: [],
    });
    expect(MAX_BULK_STUDENTS).toBe(500);
  });
});

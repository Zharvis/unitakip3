// The Roster's definition (lib/roster.ts) as Home reads it: the shortcuts on its tile.
import { describe, expect, it } from "vitest";
import { shortcuts } from "@/lib/module-manifest";
import { roster } from "@/lib/roster";

describe("the Roster's shortcuts", () => {
  it("puts Students and Groups on staff Home's Roster tile", () => {
    expect(shortcuts(roster, "staff").map((s) => s.href)).toEqual(["/students", "/groups"]);
  });

  it("has none for a Student account, which has no Roster", () => {
    expect(shortcuts(roster, "student")).toEqual([]);
  });
});

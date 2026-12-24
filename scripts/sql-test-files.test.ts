import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clientFunctionFiles, sqlTestFiles } from "./sql-test-files.mjs";

// The DB test runner finds Core tests at the top of supabase/tests and each Module's tests in its
// own subfolder (ADR 0004).
describe("sqlTestFiles", () => {
  let dir: string;
  const touch = (file: string) => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), "");
  };

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "sql-tests-"));
    touch("helpers.sql");
    touch("access_by_role.test.sql");
    touch("settings_audit.test.sql");
    touch("schedules/board.test.sql");
    touch("schedules/uni_day.test.sql");
    touch("schedules/notes.sql");
    touch("client_functions.sql");
    touch("schedules/client_functions.sql");
    mkdirSync(path.join(dir, "duties"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("lists Core and Module test files, Core first, by path relative to the folder", () => {
    expect(sqlTestFiles(dir)).toEqual([
      "access_by_role.test.sql",
      "settings_audit.test.sql",
      "schedules/board.test.sql",
      "schedules/uni_day.test.sql",
    ]);
  });

  it("filters on the relative path, so a Module's folder name selects its tests", () => {
    expect(sqlTestFiles(dir, "schedules/")).toEqual(["schedules/board.test.sql", "schedules/uni_day.test.sql"]);
    expect(sqlTestFiles(dir, "audit")).toEqual(["settings_audit.test.sql"]);
  });

  it("finds the client function catalogue, the Core's file first, skipping Modules without one", () => {
    expect(clientFunctionFiles(dir)).toEqual(["client_functions.sql", "schedules/client_functions.sql"]);
  });
});

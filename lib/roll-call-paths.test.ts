import { describe, expect, it } from "vitest";
import { publicRollCallPath, takerRollCallPath } from "@/lib/roll-call-paths";

describe("takerRollCallPath", () => {
  it.each([
    ["/attendance", "/me/attendance/roll-calls"],
    ["/attendance/", "/me/attendance/roll-calls"],
    ["/attendance/new", "/me/attendance/roll-calls/new"],
    ["/attendance/a1b2c3", "/me/attendance/roll-calls/a1b2c3"],
    // Staff-only Attendance pages and anything else stay where they are.
    ["/attendance/report", null],
    ["/attendance/students/abc123", null],
    ["/attendance/a1b2c3/edit", null],
    ["/attendance/ABC123", null],
    ["/me/attendance", null],
    ["/attendances", null],
  ])("%s -> %s", (pathname, expected) => {
    expect(takerRollCallPath(pathname)).toBe(expected);
  });
});

describe("publicRollCallPath", () => {
  it.each([
    ["/me/attendance/roll-calls", "/attendance"],
    ["/me/attendance/roll-calls/new", "/attendance/new"],
    ["/me/attendance/roll-calls/a1b2c3", "/attendance/a1b2c3"],
    ["/me/attendance", "/me/attendance"],
    ["/me/attendance/roll-callsx", "/me/attendance/roll-callsx"],
    ["/attendance/a1b2c3", "/attendance/a1b2c3"],
  ])("%s -> %s", (path, expected) => {
    expect(publicRollCallPath(path)).toBe(expected);
  });
});

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { endedOn, fileName, parseLookArgs, problemLines, runningServer } from "./look.mjs";

const parse = (...argv: string[]) => parseLookArgs(argv, { codes: ["de", "en", "tr"], fallback: "tr" });

describe("parseLookArgs", () => {
  it("opens the landing page at both widths by default", () => {
    expect(parse("--as", "staff")).toMatchObject({
      kinds: ["staff"],
      paths: ["/"],
      widths: ["phone", "computer"],
      lang: "tr",
      dark: false,
      full: false,
    });
  });

  it("takes several kinds of User, several paths and the options", () => {
    expect(parse("/home", "--as", "staff,signed-out,staff", "--width", "phone", "--lang", "en", "--dark", "/students?q=a")).toMatchObject({
      kinds: ["staff", "signed-out"],
      paths: ["/home", "/students?q=a"],
      widths: ["phone"],
      lang: "en",
      dark: true,
    });
  });

  it("returns null when asked for help", () => {
    expect(parse("--help")).toBeNull();
  });

  it.each([
    [["/home"], "--as"],
    [["--as", "teacher"], 'kind of User "teacher"'],
    [["--as", "constructor"], 'kind of User "constructor"'],
    [["--as", "staff", "--width", "tablet"], 'width "tablet"'],
    [["--as", "staff", "--lang", "fr"], 'language "fr"'],
    [["--as", "staff", "--url", "/home"], "--url"],
    [["--as", "staff", "home"], '"home"'],
    [["--as", "staff", "https://example.com/home"], '"https://example.com/home"'],
    [["--as", "staff", "//example.com/home"], '"//example.com/home"'],
  ])("refuses %j", (argv, message) => {
    expect(() => parse(...argv)).toThrow(message);
  });
});

it.each([
  [{ kind: "staff", path: "/", width: "phone" }, "staff.landing.phone.jpg"],
  [{ kind: "student", path: "/me/week?at=2026-12-24", width: "computer" }, "student.me_week-at-2026-12-24.computer.jpg"],
  [{ kind: "staff", path: "/home", width: "phone", shot: "Menu open/2", lang: "en", dark: true }, "staff.home.Menu-open_2.phone.en.dark.jpg"],
])("fileName(%j)", (look, name) => {
  expect(fileName(look)).toBe(name);
});

it("problemLines drops stack traces and colours, cuts long problems and counts repeats", () => {
  const problem = "console error: \u001b[2mBoom\u001b[22m\n  because\n    at render (http://localhost:1/chunk.js:1:2)";
  expect(problemLines([problem, "x".repeat(700), problem])).toEqual(["console error: Boom | because (2 times)", `${"x".repeat(600)}...`]);
});

it.each([
  ["/home", "http://localhost:1/home", null],
  ["/home?a=ö", "http://localhost:1/home?a=%C3%B6", null],
  ["/home#top", "http://localhost:1/home", null],
  ["/home", "http://localhost:1/login", "/login"],
  ["/admin", "http://localhost:1/settings?a=1#users", "/settings?a=1#users"],
])("endedOn(%j, %j)", (asked, url, expected) => {
  expect(endedOn(asked, url)).toBe(expected);
});

it("runningServer reads the checkout's lock file, and only while its server lives", () => {
  const checkout = mkdtempSync(path.join(tmpdir(), "look-"));
  try {
    expect(runningServer(checkout)).toBeNull();
    const lock = path.join(checkout, ".next", "dev", "lock");
    mkdirSync(path.dirname(lock), { recursive: true });
    const write = (pid: number) => writeFileSync(lock, JSON.stringify({ pid, appUrl: "http://localhost:3000" }));
    write(process.pid);
    expect(runningServer(checkout)).toMatchObject({ appUrl: "http://localhost:3000" });
    // Above the highest pid Linux and macOS give out.
    write(2 ** 30);
    expect(runningServer(checkout)).toBeNull();
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
});

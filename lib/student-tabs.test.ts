import { expect, test } from "vitest";
import { studentHref } from "./routes";
import { studentTab } from "./student-tabs";

const panels = ["schedules", "attendance"];

test("without a tab the Student page opens on the first Module's tab", () => {
  expect(studentTab(undefined, panels)).toBe("schedules");
});

test("each known tab opens: Overview and every Module offering a Student panel", () => {
  expect(studentTab("overview", panels)).toBe("overview");
  expect(studentTab("schedules", panels)).toBe("schedules");
  expect(studentTab("attendance", panels)).toBe("attendance");
});

test("an unknown tab opens the default tab", () => {
  expect(studentTab("duties", panels)).toBe("schedules");
  expect(studentTab("", panels)).toBe("schedules");
});

test("a tab given twice reads as its first value", () => {
  expect(studentTab(["overview", "attendance"], panels)).toBe("overview");
});

test("with no Student panels the page has only Overview", () => {
  expect(studentTab(undefined, [])).toBe("overview");
  expect(studentTab("schedules", [])).toBe("overview");
});

test("a link to the Student page can name the tab to open", () => {
  expect(studentHref(12)).toBe("/students/12");
  expect(studentHref(12, { tab: "schedules" })).toBe("/students/12?tab=schedules");
});

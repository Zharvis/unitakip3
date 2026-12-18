import { render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { BoardGroup, BoardLocation, BoardStudent } from "@/modules/schedules/board-now";
import { AllBoardRooms } from "./board-rooms";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const block = { source: "group", label: "Football", detail: null, color: null, club: false, oneOff: false } as never;
const student = (id: number, name: string, locationId: number, groupIds: number[]): BoardStudent => ({
  id,
  publicId: `s-${id}`,
  name,
  outsidePaused: false,
  groupIds,
  groupId: groupIds[0] ?? null,
  locationId,
  byDefault: false,
  uniPlanMissing: false,
  now: { studentId: id, locationId, block, endsAt: null } as never,
  next: null,
});

const locations: BoardLocation[] = [
  { id: 1, name: "Hall", color: null, role: null },
  { id: 2, name: "Garden", color: null, role: null },
  { id: 3, name: "Library", color: null, role: null },
];
const groups: BoardGroup[] = [
  { id: 10, publicId: "g-a", name: "Alpha", color: null, kind: "group" },
  { id: 11, publicId: "g-b", name: "Beta", color: null, kind: "group" },
];
const students = [student(1, "Ada Lovelace", 1, [10]), student(2, "Bo Berg", 1, [11]), student(3, "Cy Cole", 2, [11])];

const rooms = () => (
  <AllBoardRooms students={students} locations={locations} groups={groups} instant="2026-03-02T13:30:00Z" days={Promise.resolve(null)} />
);

test("shows every room as the Live board does: its students under their Groups, and empty rooms quiet", () => {
  render(rooms());
  const hall = screen.getByRole("region", { name: "Hall" });
  expect(within(within(hall).getByRole("region", { name: "Alpha" })).getByRole("link", { name: /Ada Lovelace/ })).toBeTruthy();
  expect(within(within(hall).getByRole("region", { name: "Beta" })).getByRole("link", { name: /Bo Berg/ })).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "Garden" })).getByRole("link", { name: /Cy Cole/ })).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "Library" })).getByText("0")).toBeTruthy();
});

test("has no Group filter, time picker or search", () => {
  render(rooms());
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(screen.queryByRole("slider")).toBeNull();
});

test("empty rooms sit together under one Empty label: on a phone a line of dots and names, the zero from lg", () => {
  render(rooms());
  const empty = screen.getByRole("region", { name: "Empty" });
  const library = within(empty).getByRole("region", { name: "Library" });
  expect(library.textContent).toBe("Library0");
  expect(within(library).getByText("0").className).toContain("max-lg:hidden");
});

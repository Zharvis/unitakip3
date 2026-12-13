import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { BoardNowData, BoardNowStudent } from "@/modules/schedules/board-now";
import { BoardNowRooms } from "./board-now-rooms";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const block = { source: "group", label: "Football", detail: null, color: null, club: false, oneOff: false } as never;
const student = (id: number, name: string, locationId: number, groupIds: number[]): BoardNowStudent => ({
  id,
  publicId: `s-${id}`,
  name,
  groupIds,
  groupId: groupIds[0] ?? null,
  locationId,
  byDefault: false,
  uniPlanMissing: false,
  block,
  endsAt: null,
});

const data: Pick<BoardNowData, "students" | "locations" | "groups"> = {
  locations: [
    { id: 1, name: "Hall", color: null, role: null },
    { id: 2, name: "Garden", color: null, role: null },
  ],
  groups: [
    { id: 10, publicId: "g-a", name: "Alpha", color: null, kind: "group" },
    { id: 11, publicId: "g-b", name: "Beta", color: null, kind: "group" },
  ],
  students: [student(1, "Ada Lovelace", 1, [10]), student(2, "Bo Berg", 1, [11]), student(3, "Cy Cole", 2, [11])],
};

test("shows every room with its students, and the Group filter narrows them", async () => {
  const user = userEvent.setup();
  render(<BoardNowRooms {...data} />);
  expect(screen.getByRole("region", { name: "Hall" })).toBeTruthy();
  expect(screen.getByRole("link", { name: /Ada Lovelace/ })).toBeTruthy();
  expect(screen.getByRole("link", { name: /Cy Cole/ })).toBeTruthy();

  await user.click(screen.getByRole("combobox", { name: "Group or Club" }));
  await user.click(await screen.findByRole("option", { name: "Beta" }));

  expect(screen.queryByRole("link", { name: /Ada Lovelace/ })).toBeNull();
  expect(within(screen.getByRole("region", { name: "Hall" })).getByRole("link", { name: /Bo Berg/ })).toBeTruthy();
  expect(screen.getByRole("link", { name: /Cy Cole/ })).toBeTruthy();
});

test("has no time picker or search", () => {
  render(<BoardNowRooms {...data} />);
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(screen.queryByLabelText(/time of day|date/i)).toBeNull();
});

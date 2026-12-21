import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { PublishedRound } from "@/modules/duties/plans-model";
import { PlanEditor } from "./plan-editor";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

vi.setConfig({ testTimeout: 20_000 });

beforeEach(() =>
  // A desktop: the picker is a popover on its cell.
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes(">="),
    addEventListener() {},
    removeEventListener() {},
  })),
);
afterEach(() => vi.unstubAllGlobals());

const KITCHEN: DutyType = {
  id: 1,
  code: "KIT",
  name: "Kitchen",
  description: null,
  kind: "duty",
  areaId: 1,
  areaName: "House",
  areaPosition: 0,
  position: 0,
  retiredAt: null,
};
const ROUND: PublishedRound = {
  roundNumber: 1,
  plan: {
    id: 5,
    publicId: "plan-5",
    status: "archived",
    title: "November",
    publishedAt: "2026-11-01T11:00:00Z",
    publishedBy: null,
    publishedByName: null,
    createdAt: "2026-11-01T11:00:00Z",
    updatedAt: "2026-11-01T11:00:00Z",
  },
  assignments: [{ dutyTypeId: 1, studentId: 1 }],
};
const student = (id: number, firstName: string) => ({ id, firstName, lastName: "Lovelace", isActive: true, groupIds: [] });

function setup() {
  const onSave = vi.fn(async () => null);
  render(
    <PlanEditor
      rounds={[ROUND]}
      dutyTypes={[KITCHEN]}
      students={[student(1, "Ada"), student(2, "Grace")]}
      groups={[]}
      initial={{ title: "", day: "2026-10-01", time: "12:00", assignments: [] }}
      columnLabel="New round"
      saveLabel="Record round"
      cancelHref="/duties/archive"
      onSave={onSave}
    />,
  );
  return { onSave, user: userEvent.setup() };
}

test("Start from copies a round's assignments, and saving sends title, time and assignments", async () => {
  const { user, onSave } = setup();
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Record round" });
  const startFrom = screen.getByRole("combobox", { name: "Start from" });
  expect(startFrom.textContent).toBe("Empty plan");
  expect(save.disabled).toBe(true);

  await user.click(startFrom);
  await user.click(await screen.findByRole("option", { name: /November/ }));
  expect(screen.getByText("1 student assigned")).toBeTruthy();
  expect(save.disabled).toBe(false);

  await user.type(screen.getByRole("textbox", { name: "Plan title (optional)" }), "October");
  await user.click(save);
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      title: "October",
      day: "2026-10-01",
      time: "12:00",
      assignments: [{ studentId: 1, dutyTypeId: 1 }],
    }),
  );
});

test("choosing Empty plan again clears the copied assignments", async () => {
  const { user } = setup();
  const startFrom = screen.getByRole("combobox", { name: "Start from" });
  await user.click(startFrom);
  await user.click(await screen.findByRole("option", { name: /November/ }));
  await user.click(startFrom);
  await user.click(await screen.findByRole("option", { name: "Empty plan" }));
  expect(screen.getByText("No students assigned")).toBeTruthy();
});

test("a cell's picker assigns a Duty by click and closes", async () => {
  const { user } = setup();
  const cell = screen.getByRole("button", { name: /^Edit draft duty for Grace Lovelace/ });
  await user.click(cell);
  await screen.findByRole("dialog", { name: "Assign duty for Grace Lovelace" });
  await user.click(await screen.findByRole("option", { name: /Kitchen/ }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("button", { name: /^Edit draft duty for Grace Lovelace/ }).textContent).toBe("KIT");
  expect(screen.getByText("1 student assigned")).toBeTruthy();
});

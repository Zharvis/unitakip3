import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { StudentChecklist } from "./student-checklist";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const students = [
  { id: 1, firstName: "Ali", lastName: "Kaya", groupId: 20 },
  { id: 2, firstName: "Bora", lastName: "Demir", groupId: 20 },
  { id: 3, firstName: "Cem", lastName: "Kaya", groupId: null },
];
const groups = [{ id: 20, name: "Year 5", color: null }];

const submitted = () => new FormData(document.querySelector("form")!).getAll("picked");
const count = () => screen.getByRole("status").textContent;

function setup(defaultChecked: number[] = []) {
  render(
    <form>
      <StudentChecklist students={students} groups={groups} defaultChecked={defaultChecked} name="picked" />
    </form>,
  );
  return userEvent.setup();
}

test("every student is a named checkbox under its Group, and the ticked ones are submitted", async () => {
  const user = setup([2]);

  expect(within(screen.getByRole("region", { name: "Year 5" })).getAllByRole("checkbox").map((c) => c.getAttribute("aria-checked"))).toEqual([
    "false",
    "true",
  ]);
  expect(submitted()).toEqual(["2"]);

  await user.click(screen.getByRole("checkbox", { name: "Cem Kaya" }));
  screen.getByRole("checkbox", { name: "Bora Demir" }).focus();
  await user.keyboard(" ");

  expect(submitted()).toEqual(["3"]);
  expect(count()).toBe("1 student selected");
});

test("the named search hides rows without unticking them, and Select all shown ticks what is left", async () => {
  const user = setup([2]);

  await user.type(screen.getByRole("searchbox", { name: "Search students" }), "kaya");
  expect(screen.getAllByRole("checkbox").map((c) => c.getAttribute("aria-label") ?? c.closest("label")!.textContent)).toEqual([
    "Ali Kaya",
    "Cem Kaya",
  ]);
  await user.click(screen.getByRole("button", { name: "Select all shown" }));

  expect(submitted()).toEqual(["1", "2", "3"]);
  expect(count()).toBe("3 students selected");
});

test("Clear unticks everyone and is off while nobody is ticked", async () => {
  const user = setup([1, 3]);
  const clear = screen.getByRole<HTMLButtonElement>("button", { name: "Clear" });

  await user.click(clear);

  expect(submitted()).toEqual([]);
  expect(clear.disabled).toBe(true);
});

test("a search with no match says so", async () => {
  const user = setup();

  await user.type(screen.getByRole("searchbox", { name: "Search students" }), "zzz");

  expect(screen.getByText("No student matches.")).toBeTruthy();
  expect(screen.queryAllByRole("checkbox")).toEqual([]);
});

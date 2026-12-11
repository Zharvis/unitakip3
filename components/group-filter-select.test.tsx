import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { GroupFilterSelect } from "@/components/group-filter-select";

vi.mock("@/lib/i18n/client", () => ({
  useI18n: () => ({ t: (key: string) => key, f: { compare: (a: string, b: string) => a.localeCompare(b) } }),
}));

const groups = [
  { publicId: "g-b", name: "Beta", kind: "group" as const },
  { publicId: "g-a", name: "Alpha", kind: "group" as const },
  { publicId: "c-1", name: "Chess", kind: "club" as const },
];

test.each([
  { value: null, shown: "board.allStudents" },
  { value: "g-a", shown: "Alpha" },
  { value: "c-1", shown: "Chess" },
])("the labelled trigger shows $shown for value $value before the list opens", ({ value, shown }) => {
  render(<GroupFilterSelect value={value} groups={groups} onChange={() => {}} />);

  expect(screen.getByRole("combobox", { name: "board.groupFilter" }).textContent).toBe(shown);
});

test.each([
  { from: null, pick: "Alpha", reported: "g-a" },
  { from: null, pick: "Chess", reported: "c-1" },
  { from: "g-a", pick: "board.allStudents", reported: null },
])("picking $pick reports $reported", async ({ from, pick, reported }) => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<GroupFilterSelect value={from} groups={groups} onChange={onChange} />);

  await user.click(screen.getByRole("combobox", { name: "board.groupFilter" }));
  await user.click(await screen.findByRole("option", { name: pick }));

  expect(onChange).toHaveBeenCalledExactlyOnceWith(reported);
});

test("lists everyone first, then Groups and Clubs by name under their headings", async () => {
  const user = userEvent.setup();
  render(<GroupFilterSelect value={null} groups={groups} onChange={() => {}} />);

  await user.click(screen.getByRole("combobox", { name: "board.groupFilter" }));

  const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
  expect(options).toEqual(["board.allStudents", "Alpha", "Beta", "Chess"]);
  expect(screen.getAllByRole("group").map((g) => g.getAttribute("aria-labelledby") !== null)).toEqual([true, true]);
});

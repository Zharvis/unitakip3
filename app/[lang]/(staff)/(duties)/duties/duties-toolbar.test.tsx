import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { DutiesToolbar } from "./duties-toolbar";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

function setup(props: Partial<React.ComponentProps<typeof DutiesToolbar>> = {}) {
  const calls = {
    onGroupChange: vi.fn(),
    onSearchChange: vi.fn(),
    onUnassignedOnlyChange: vi.fn(),
    onShowInactiveChange: vi.fn(),
  };
  render(
    <DutiesToolbar
      groups={[{ id: 7, publicId: "g-7", name: "Year 5", kind: "group" }]}
      groupId={null}
      search=""
      unassignedOnly={false}
      showInactive
      {...calls}
      {...props}
    />,
  );
  return { ...calls, user: userEvent.setup() };
}

test("the search field is named and reports what is typed", async () => {
  const { user, onSearchChange } = setup();
  await user.type(screen.getByRole("searchbox", { name: "Search students" }), "a");
  expect(onSearchChange).toHaveBeenCalledExactlyOnceWith("a");
});

test.each<[string, "onUnassignedOnlyChange" | "onShowInactiveChange", boolean]>([
  ["Unassigned only", "onUnassignedOnlyChange", true],
  ["Show inactive", "onShowInactiveChange", false],
])("the %s checkbox reports its next state, by click and by Space", async (name, callback, next) => {
  const { user, ...calls } = setup();
  const box = screen.getByRole("checkbox", { name });
  expect(box.getAttribute("aria-checked")).toBe(String(!next));

  await user.click(box);
  expect(calls[callback]).toHaveBeenLastCalledWith(next);

  box.focus();
  await user.keyboard(" ");
  expect(calls[callback]).toHaveBeenCalledTimes(2);
});

test("Show inactive is left out where the page doesn't offer it", () => {
  setup({ onShowInactiveChange: undefined });
  expect(screen.queryByRole("checkbox", { name: "Show inactive" })).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Unassigned only" })).toBeTruthy();
});

test("picking a Group reports its id", async () => {
  const { user, onGroupChange } = setup();
  await user.click(screen.getByRole("combobox", { name: "Group or Club" }));
  await user.click(await screen.findByRole("option", { name: "Year 5" }));
  expect(onGroupChange).toHaveBeenCalledExactlyOnceWith(7);
});

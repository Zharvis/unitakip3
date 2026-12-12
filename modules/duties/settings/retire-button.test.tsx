import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { RetireDutyTypeButton } from "./retire-button";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

async function open(counts = { activeCount: 2, draftCount: 1 }) {
  const user = userEvent.setup();
  const sent: Record<string, FormDataEntryValue>[] = [];
  render(
    <form
      onSubmit={(e) => {
        e.preventDefault();
        sent.push(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      <input type="hidden" name="id" value="5" />
      <RetireDutyTypeButton name="Kitchen" {...counts} />
    </form>,
  );
  const opener = screen.getByRole("button", { name: "Retire" });
  await user.click(opener);
  const dialog = await screen.findByRole("alertdialog", { name: "Retire duty type?" });
  return { user, sent, opener, dialog };
}

test.each<[string, (user: UserEvent) => Promise<void>]>([
  ["Cancel", (user) => user.click(screen.getByRole("button", { name: "Cancel" }))],
  ["Escape", (user) => user.keyboard("{Escape}")],
])("%s leaves the Duty type as it is, with focus back on Retire", async (_, dismiss) => {
  const { user, sent, opener } = await open();
  await dismiss(user);
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(sent).toEqual([]);
  expect(document.activeElement).toBe(opener);
});

test("Retire in the dialog submits the form the button sits in, once", async () => {
  const { user, sent, dialog } = await open();
  expect(dialog.textContent).toContain("Kitchen");
  await user.click(within(dialog).getByRole("button", { name: "Retire" }));

  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(sent).toEqual([{ id: "5" }]);
});

test.each<[string, { activeCount: number; draftCount: number }, RegExp]>([
  ["assignments", { activeCount: 2, draftCount: 1 }, /Retire Kitchen\? This will remove 2 active assignments and 1 draft assignment\./],
  ["no assignments", { activeCount: 0, draftCount: 0 }, /Retire Kitchen\? It will no longer be offered/],
])("the question says what retiring removes, with %s", async (_, counts, text) => {
  const { dialog } = await open(counts);
  expect(dialog.textContent).toMatch(text);
});

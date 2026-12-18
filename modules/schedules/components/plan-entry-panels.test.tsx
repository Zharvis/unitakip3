import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { PlanEditorProps } from "@/modules/schedules/components/plan-editor";
import type { EntryForm } from "@/modules/schedules/components/plan-entry-form";
import { EntrySheet, EntryTray, SheetPeek } from "@/modules/schedules/components/plan-entry-panels";
import type { GridEntry } from "@/modules/schedules/components/weekly-plan";

vi.mock("@/lib/i18n/client", () => ({
  useI18n: () => ({
    t: (key: string, values?: { count?: number }) => (values?.count === undefined ? key : `${key}:${values.count}`),
    f: { clock: (time: string) => time.slice(0, 5) },
  }),
}));
// The fields of the form are tested with it; here they would only need a full EntryForm.
vi.mock("@/modules/schedules/components/plan-entry-form", () => {
  const none = () => null;
  return { DayChips: none, DayPresets: none, FormError: none, LengthChips: none, LocationChoice: none, OtherDaysChoice: none, TimeStepper: none };
});

const props = { entries: [], actions: {} } as unknown as PlanEditorProps;

function entryForm(over: Partial<EntryForm> = {}) {
  const form = {
    editing: true,
    title: "Maths",
    setTitle: vi.fn(),
    days: [1],
    canSave: true,
    pending: false,
    save: vi.fn(),
    remove: vi.fn(),
    close: vi.fn(),
    targets: [],
    ...over,
  };
  return form as typeof form & EntryForm;
}

test.each<[string, Partial<EntryForm>, string, string]>([
  ["an existing entry", { editing: true }, "plan.editEntry", "common.save"],
  ["new entries", { editing: false, days: [1, 2, 3] }, "plan.newEntry", "plan.addEntries:3"],
])("the entry sheet for %s is a named dialog with focus on its submit button, which saves", async (_, over, name, submit) => {
  const user = userEvent.setup();
  const form = entryForm(over);
  render(<EntrySheet form={form} props={props} />);

  await screen.findByRole("dialog", { name });
  const save = screen.getByRole("button", { name: submit });
  await waitFor(() => expect(document.activeElement).toBe(save));
  expect(screen.queryAllByRole("button", { name: "common.delete" }).length).toBe(over.editing ? 1 : 0);

  await user.type(screen.getByRole("textbox", { name: "common.title" }), "!");
  expect(form.setTitle).toHaveBeenLastCalledWith("Maths!");

  await user.click(save);
  expect(form.save).toHaveBeenCalledTimes(1);
  expect(form.close).not.toHaveBeenCalled();
});

test("an entry that can't be saved has a disabled submit button", async () => {
  render(<EntrySheet form={entryForm({ canSave: false })} props={props} />);
  await screen.findByRole("dialog", { name: "plan.editEntry" });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "common.save" }).disabled).toBe(true);
});

test.each<[string, (user: UserEvent) => Promise<void>]>([
  ["Escape", (user) => user.keyboard("{Escape}")],
  ["the close button", (user) => user.click(screen.getByRole("button", { name: "common.close" }))],
])("%s closes the entry sheet without saving", async (_, close) => {
  const user = userEvent.setup();
  const form = entryForm();
  render(<EntrySheet form={form} props={props} />);
  await screen.findByRole("dialog", { name: "plan.editEntry" });
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "common.save" })));

  await close(user);

  expect(form.close).toHaveBeenCalledTimes(1);
  expect(form.save).not.toHaveBeenCalled();
});

const panels = {
  sheet: (form: EntryForm) => <EntrySheet form={form} props={props} />,
  tray: (form: EntryForm) => <EntryTray form={form} props={props} />,
};

test.each<[keyof typeof panels, string, (user: UserEvent) => Promise<void>, number]>([
  ["sheet", "Cancel", (user) => user.click(screen.getByRole("button", { name: "common.cancel" })), 0],
  ["sheet", "Escape", (user) => user.keyboard("{Escape}"), 0],
  ["sheet", "Delete", (user) => user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "common.delete" })), 1],
  ["tray", "Escape", (user) => user.keyboard("{Escape}"), 0],
  ["tray", "Delete", (user) => user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "common.delete" })), 1],
])("deleting an entry in the %s asks first; answered with %s", async (panel, _, answer, removed) => {
  const user = userEvent.setup();
  const form = entryForm();
  render(panels[panel](form));
  const del = await screen.findByRole("button", { name: "common.delete" });

  await user.click(del);
  await screen.findByRole("alertdialog", { name: "plan.deleteConfirm" });
  expect(form.remove).not.toHaveBeenCalled();

  await answer(user);

  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(form.remove).toHaveBeenCalledTimes(removed);
  // The question closed, not the panel under it.
  expect(form.close).not.toHaveBeenCalled();
  expect(form.save).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(del);
});

test("the tray is a named form: Cancel closes it, the submit button saves", async () => {
  const user = userEvent.setup();
  const form = entryForm({ editing: false, days: [] });
  render(<EntryTray form={form} props={props} />);

  expect(screen.getByRole("form", { name: "plan.newEntry" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "plan.addEntries:1" }));
  expect(form.save).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "common.cancel" }));
  expect(form.close).toHaveBeenCalledTimes(1);
});

test.each<[string, GridEntry["title"], string]>([
  ["its title", "Maths", "Maths"],
  ["its location's name when it has no title", null, "Room 2"],
])("the peek shows the selected entry by %s with its times, and a press opens the sheet", async (_, title, shown) => {
  const user = userEvent.setup();
  const onOpen = vi.fn();
  const onDismiss = vi.fn();
  const entry = { title, start_time: "08:00:00", end_time: "09:30:00" } as GridEntry;
  render(<SheetPeek entry={entry} fallbackTitle="Room 2" onOpen={onOpen} onDismiss={onDismiss} />);

  const peek = screen.getByRole("button", { name: "plan.editEntry" });
  expect(peek.textContent).toBe(`${shown}08:00–09:30`);
  await user.click(peek);

  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(onDismiss).not.toHaveBeenCalled();
});

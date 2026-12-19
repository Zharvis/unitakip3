import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { PlanEditor, type PlanEditorActions } from "@/modules/schedules/components/plan-editor";
import { SaveStatus, SaveStatusProvider } from "@/modules/schedules/components/save-status";
import { UniPlanDraft } from "@/modules/schedules/components/uni-plan-draft";
import type { GridEntry } from "@/modules/schedules/components/weekly-plan";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

// Medicine 08:15–13:15 on Monday, Tuesday and Thursday; on Wednesday it ends earlier.
const medicine: GridEntry = { id: 1, weekday: 1, start_time: "08:15", end_time: "13:15", title: "Medicine" };
const entries: GridEntry[] = [
  medicine,
  { ...medicine, id: 2, weekday: 2 },
  { ...medicine, id: 3, weekday: 3, end_time: "12:00" },
  { ...medicine, id: 4, weekday: 4 },
  { id: 5, weekday: 1, start_time: "15:00", end_time: "16:00", title: "Physics" },
];

function setup(list = entries) {
  const ok = { ok: true } as const;
  const actions = {
    add: vi.fn<PlanEditorActions["add"]>(async () => ok),
    update: vi.fn<PlanEditorActions["update"]>(async () => ok),
    updateEach: vi.fn<PlanEditorActions["updateEach"]>(async () => ok),
    remove: vi.fn<PlanEditorActions["remove"]>(async () => ok),
  };
  render(
    <SaveStatusProvider>
      <SaveStatus />
      <PlanEditor entries={list} actions={actions} />
    </SaveStatusProvider>,
  );
  return { user: userEvent.setup(), actions };
}

/** Opens Monday's entry with this title in the entry sheet (the editor shows one day in jsdom). */
async function openEntry(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.click(screen.getAllByRole("button", { name: new RegExp(title) })[0]);
  await user.click(screen.getByRole("button", { name: "Edit entry" }));
  return screen.findByRole("dialog", { name: "Edit entry" });
}

const primaries = () => screen.queryAllByRole("button").filter((b) => /(^|\s)bg-pine(\s|$)/.test(b.className));

afterEach(() => {
  vi.unstubAllGlobals();
});

test("editing an entry offers its other weekdays, and applies the change there too", async () => {
  const { user, actions } = setup();
  const sheet = await openEntry(user, "Medicine");

  await user.click(within(sheet).getByRole("checkbox", { name: "Also apply to the same entry on Tue and Thu" }));
  await user.click(within(sheet).getAllByRole("button", { name: "15 minutes later" })[1]);
  await user.click(within(sheet).getByRole("button", { name: "Save" }));

  // One call for all three days, so either all of them change or none does.
  await waitFor(() =>
    expect(actions.updateEach.mock.calls).toEqual([[[1, 2, 4], { start_time: "08:15", end_time: "13:30", title: "Medicine" }, null]]),
  );
  expect(actions.update).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Saved"));
});

test("left unticked, only the opened entry changes", async () => {
  const { user, actions } = setup();
  const sheet = await openEntry(user, "Medicine");
  await user.click(within(sheet).getAllByRole("button", { name: "15 minutes later" })[1]);
  await user.click(within(sheet).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(actions.update.mock.calls.map(([id]) => id)).toEqual([1]));
  expect(actions.updateEach).not.toHaveBeenCalled();
});

test("deleting with the other weekdays ticked removes the entry on every one of them", async () => {
  const { user, actions } = setup();
  const sheet = await openEntry(user, "Medicine");
  await user.click(within(sheet).getByRole("checkbox", { name: /Also apply/ }));
  await user.click(within(sheet).getByRole("button", { name: "Delete" }));
  const confirm = await screen.findByRole("alertdialog", { name: "Delete these 3 entries?" });
  await user.click(within(confirm).getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(actions.remove.mock.calls).toEqual([[[1, 2, 4]]]));
});

test("an entry on no other weekday has nothing to apply to", async () => {
  const { user } = setup();
  const sheet = await openEntry(user, "Physics");
  expect(within(sheet).queryByRole("checkbox")).toBeNull();
});

test("a change that fails shows as not saved", async () => {
  const { user, actions } = setup();
  actions.update.mockResolvedValue({ error: { key: "errors.unsaved" } } satisfies ActionState);
  const sheet = await openEntry(user, "Physics");
  await user.click(within(sheet).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Not saved"));
});

test("the editor has one primary button; while the week view's entry bar is open, that is its save button", async () => {
  // A wide editor: the week view, with the entry form in a bar under the grid.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private cb: ResizeObserverCallback) {}
      observe() {
        this.cb([{ contentRect: { width: 900 } } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      disconnect() {}
    },
  );
  const { user } = setup();
  expect(primaries().map((b) => b.textContent)).toEqual(["Add entry"]);

  await user.click(screen.getByRole("button", { name: "Add entry" }));
  await screen.findByRole("form", { name: "New entry" });
  expect(primaries().map((b) => b.textContent)).toEqual(["Add 5 entries"]);
});

test("on the student's uni plan draft, sending it is the one primary button", () => {
  render(<UniPlanDraft initial={entries} fixedLocation={null} submitAction={async () => null} />);
  expect(primaries().map((b) => b.textContent)).toEqual(["Send to staff"]);
});

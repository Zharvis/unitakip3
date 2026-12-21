import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { DutyPlanMeta } from "@/modules/duties/plans-model";
import { FloatingActionButton, PageActionsProvider } from "@/components/page-actions";
import { DraftEditor } from "./draft-editor";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n(), useAppPath: () => "/duties/draft" };
});

const calls = vi.hoisted(() => ({
  forms: [] as { action: string; form: Record<string, FormDataEntryValue> }[],
  duties: [] as unknown[][],
  undone: [] as unknown[][],
  plus: [] as unknown[][],
  /** While set, a cell's save waits for it: the edit stays pending. */
  hold: null as Promise<void> | null,
  /** While set, a cell's save gets no answer, as offline. */
  offline: false,
}));
vi.mock("../actions", () => {
  const form = (action: string) => async (_: ActionState, data?: FormData): Promise<ActionState> => {
    calls.forms.push({ action, form: data ? Object.fromEntries(data) : {} });
    return { ok: true };
  };
  return {
    saveDraftTitle: form("saveDraftTitle"),
    discardDraft: form("discardDraft"),
    publishDraft: form("publishDraft"),
    fairAssignDraftUnassignedAction: async () => ({
      ok: true,
      notice: { key: "duties.draft.fairAssignDone", values: { count: 2 } },
      added: [
        { studentId: 1, dutyTypeId: 1 },
        { studentId: 2, dutyTypeId: 2 },
      ],
    }),
    addFairStudentToDutyAction: async (...args: unknown[]) => {
      calls.plus.push(args);
      return { ok: true, added: { studentId: 2, dutyTypeId: args[1] } };
    },
    undoFairAssignAction: async (...args: unknown[]) => {
      calls.undone.push(args);
      return { ok: true, notice: { key: "duties.draft.fairAssignUndone" } };
    },
    setDraftStudentDutiesAction: async (...args: unknown[]) => {
      calls.duties.push(args);
      await calls.hold;
      if (calls.offline) throw new TypeError("Failed to fetch");
      return null;
    },
  };
});

// The whole editor re-renders on every key: slow when the machine is busy.
vi.setConfig({ testTimeout: 20_000 });

beforeEach(() => {
  calls.forms.length = 0;
  calls.duties.length = 0;
  calls.undone.length = 0;
  calls.plus.length = 0;
  calls.hold = null;
  calls.offline = false;
  // A desktop: the picker is a popover on its cell, Coverage a sidebar.
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes(">="),
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(() => vi.unstubAllGlobals());

const duty = (id: number, code: string, name: string): DutyType => ({
  id,
  code,
  name,
  description: null,
  kind: "duty",
  areaId: 1,
  areaName: "House",
  areaPosition: 0,
  position: id,
  retiredAt: null,
});
const DRAFT: DutyPlanMeta = {
  id: 77,
  publicId: "draft-77",
  status: "draft",
  title: "December",
  publishedAt: null,
  publishedBy: null,
  publishedByName: null,
  createdAt: "2026-12-01T10:00:00Z",
  updatedAt: "2026-12-01T10:00:00Z",
};
const student = (id: number, firstName: string) => ({ id, firstName, lastName: "Lovelace", isActive: true, groupIds: [] });

function setup(draftAssignments: { studentId: number; dutyTypeId: number }[] = []) {
  render(
    <PageActionsProvider>
      <DraftEditor
        draft={DRAFT}
        draftAssignments={draftAssignments}
        rounds={[]}
        planned={[]}
        upcomingCycles={[]}
        dutyTypes={[duty(1, "KIT", "Kitchen"), duty(2, "HAL", "Hallway")]}
        students={[student(1, "Ada"), student(2, "Grace")]}
        groups={[]}
        facilityName="Lovelace House"
      />
      <FloatingActionButton />
    </PageActionsProvider>,
  );
  return userEvent.setup();
}

const cell = (name: string) => screen.getByRole("button", { name: new RegExp(`^Edit draft duty for ${name} Lovelace`) });
const search = () => screen.findByRole("combobox", { name: "Filter duties" });

test("a Draft cell opens its picker; Enter assigns and moves the picker to the next Student", async () => {
  const user = setup();
  await user.click(cell("Ada"));
  await screen.findByRole("dialog", { name: "Assign duty for Ada Lovelace" });
  expect(cell("Ada").getAttribute("aria-expanded")).toBe("true");
  const first = await search();
  await waitFor(() => expect(document.activeElement).toBe(first));

  await user.keyboard("{Enter}");
  await screen.findByRole("dialog", { name: "Assign duty for Grace Lovelace" });
  expect(calls.duties).toEqual([[77, 1, [1]]]);
  const second = await search();
  await waitFor(() => expect(document.activeElement).toBe(second));

  // Grace is the last row: Enter assigns, closes and gives focus back to her cell.
  await user.keyboard("{ArrowDown}{Enter}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls.duties.at(-1)).toEqual([77, 2, [2]]);
  await waitFor(() => expect(document.activeElement).toBe(cell("Grace")));
});

test("Escape closes the picker with focus back on its cell; the cell's own click closes it too", async () => {
  const user = setup();
  await user.click(cell("Ada"));
  const input = await search();
  await waitFor(() => expect(document.activeElement).toBe(input));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(cell("Ada")));

  await user.click(cell("Ada"));
  await search();
  await user.click(cell("Ada"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(cell("Ada").getAttribute("aria-expanded")).toBe("false");
});

test("Tab past the picker's last control moves it to the next row", async () => {
  const user = setup();
  await user.click(cell("Ada"));
  const input = await search();
  await waitFor(() => expect(document.activeElement).toBe(input));

  // Search, Multiple; Clear is disabled while Ada has no Duty.
  await user.tab();
  await user.tab();
  await screen.findByRole("dialog", { name: "Assign duty for Grace Lovelace" });
  expect(calls.duties).toEqual([]);
});

test("the arrow keys move between the Draft cells", async () => {
  const user = setup();
  cell("Ada").focus();
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(cell("Grace"));
  await user.keyboard("{ArrowUp}");
  expect(document.activeElement).toBe(cell("Ada"));
});

test("the title form submits the draft's id and the new title", async () => {
  const user = setup();
  const title = screen.getByRole<HTMLInputElement>("textbox", { name: "Plan title (optional)" });
  expect(title.value).toBe("December");
  await user.clear(title);
  await user.type(title, "January");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls.forms).toEqual([{ action: "saveDraftTitle", form: { draftId: "77", title: "January" } }]));
});

test.each<[string, string, string, string, Record<string, string>]>([
  ["Discard draft", "Discard draft duty plan?", "Discard draft", "discardDraft", { draftId: "77" }],
  ["Publish", "Publish duty plan?", "Publish plan", "publishDraft", {}],
])("%s asks first: Cancel does nothing, confirming runs the action", async (openName, title, confirmName, action, form) => {
  const user: UserEvent = setup();
  const opener = screen.getByRole("button", { name: openName });

  await user.click(opener);
  let dialog = await screen.findByRole("dialog", { name: title });
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls.forms).toEqual([]);
  expect(document.activeElement).toBe(opener);

  await user.click(opener);
  dialog = await screen.findByRole("dialog", { name: title });
  await user.click(within(dialog).getByRole("button", { name: confirmName }));
  await waitFor(() => expect(calls.forms).toEqual([{ action, form }]));
});

test("fair-assign says what it did and undoes exactly that in one step", async () => {
  const user = setup();
  await user.click(screen.getByRole("button", { name: /^Fair-assign unassigned/ }));
  await screen.findByText("Fairly assigned 2 unassigned students.");
  await user.click(await screen.findByRole("button", { name: "Undo" }));
  await waitFor(() =>
    expect(calls.undone).toEqual([
      [
        77,
        [
          { studentId: 1, dutyTypeId: 1 },
          { studentId: 2, dutyTypeId: 2 },
        ],
      ],
    ]),
  );
  await screen.findByText("Fair-assign undone.");
});

test("a Duty's + adds the fairest Student, names them in the toast, and Undo takes back just that one", async () => {
  const user = setup();
  await user.click(screen.getByRole("button", { name: "Add a student fairly to Kitchen" }));
  await waitFor(() => expect(calls.plus).toEqual([[77, 1, "last10"]]));
  await screen.findByText("Added Grace Lovelace to Kitchen.");
  await user.click(await screen.findByRole("button", { name: "Undo" }));
  await waitFor(() => expect(calls.undone).toEqual([[77, [{ studentId: 2, dutyTypeId: 1 }]]]));
});

test("the + is disabled once every active Student has a Duty", () => {
  setup([
    { studentId: 1, dutyTypeId: 1 },
    { studentId: 2, dutyTypeId: 2 },
  ]);
  expect(screen.getByRole("button", { name: "Add a student fairly to Kitchen" }).getAttribute("aria-disabled")).toBe("true");
});

test("the + is disabled, with a hint, while a cell edit is still saving", async () => {
  const user = setup();
  let release!: () => void;
  calls.hold = new Promise<void>((resolve) => (release = resolve));
  await user.click(cell("Ada"));
  await search();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(calls.duties).toEqual([[77, 1, [1]]]));

  const plus = screen.getByRole("button", { name: "Add a student fairly to Hallway" });
  await waitFor(() => expect(plus.getAttribute("aria-disabled")).toBe("true"));
  plus.focus();
  expect((await screen.findByRole("tooltip")).textContent).toBe("Wait until your changes are saved.");
  release();
});

test("on a phone a handful of page actions, each a verb; the title edits from the title itself", async () => {
  const user = setup();
  await user.click(screen.getByRole("button", { name: "Actions" }));
  const items = (await screen.findAllByRole("menuitem")).map((item) => item.textContent);
  expect(items.toReversed()).toEqual([
    "Fair-assign unassigned",
    "Show coverage",
    "Filter students",
    "Schedule publish…",
    "Discard draft",
  ]);
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "Edit title" }));
  const dialog = await screen.findByRole("dialog", { name: "Edit title" });
  const title = within(dialog).getByRole<HTMLInputElement>("textbox", { name: "Plan title (optional)" });
  expect(title.value).toBe("December");
  await user.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls.forms).toEqual([{ action: "saveDraftTitle", form: { draftId: "77", title: "December" } }]));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("on a phone, Fairness and Preview open from the Coverage drawer", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const user = setup();
  await user.click(screen.getByRole("button", { name: "Actions" }));
  await user.click(await screen.findByRole("menuitem", { name: "Show coverage" }));
  let drawer = await screen.findByRole("dialog", { name: "Coverage" });
  await user.click(within(drawer).getByRole("button", { name: "Show fairness tally" }));
  await screen.findByRole("dialog", { name: "Fairness tally" });
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Coverage" })).toBeNull());
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  await user.click(screen.getByRole("button", { name: "Actions" }));
  await user.click(await screen.findByRole("menuitem", { name: "Show coverage" }));
  drawer = await screen.findByRole("dialog", { name: "Coverage" });
  await user.click(within(drawer).getByRole("button", { name: "Preview the plan" }));
  const preview = await screen.findByRole("dialog", { name: "Draft preview" });
  // Its printed sheet heads with the Facility, as the Duties page's does.
  expect(within(preview).getByText("Lovelace House")).toBeTruthy();
});

test("a fair-assign's Undo is offered only while no cell edit is still saving", async () => {
  const user = setup();
  await user.click(screen.getByRole("button", { name: /^Fair-assign unassigned/ }));
  await screen.findByRole("button", { name: "Undo" });

  let release!: () => void;
  calls.hold = new Promise<void>((resolve) => (release = resolve));
  await user.click(cell("Ada"));
  await search();
  await user.keyboard("{Escape}");
  await user.click(cell("Grace"));
  await search();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(calls.duties).toEqual([[77, 2, [1]]]));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull());

  release();
  await screen.findByRole("button", { name: "Undo" });
});

test("a cell's save that gets no answer says it wasn't saved, and the page stays", async () => {
  const user = setup();
  calls.offline = true;
  await user.click(cell("Ada"));
  await search();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(calls.duties).toEqual([[77, 1, [1]]]));
  // Shown on the page (and read out by the announcer).
  expect(await screen.findAllByText("Not saved. Check your connection and try again.")).not.toHaveLength(0);
  expect(cell("Ada")).toBeTruthy();
});

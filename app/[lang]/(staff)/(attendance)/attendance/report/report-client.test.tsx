import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { WeightedMark } from "@/modules/attendance/lists";
import { buildReport, type ReportStudent } from "@/modules/attendance/report-model";
import { ReportClient } from "./report-client";

const save = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock("./actions", () => ({ saveReportMatrixEdits: save }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", () => ({ default: (props: React.ComponentProps<"a">) => <a {...props} /> }));
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const mark = (id: number, key: WeightedMark["key"], name: string, code: string, weight: number | null): WeightedMark => ({
  id,
  key,
  name,
  code,
  color: "#336699",
  position: id,
  onTap: false,
  retiredAt: null,
  weight,
});
const marks = [mark(1, "present", "Present", "p", 100), mark(2, "absent", "Absent", "a", 0), mark(4, null, "Late", "l", 75)];

const person = (studentId: number, firstName: string, lastName: string): ReportStudent => ({
  studentId,
  publicId: `st-${studentId}`,
  firstName,
  lastName,
  name: `${firstName} ${lastName}`,
  isActive: true,
});

const report = buildReport({
  rollCalls: [
    { id: 101, publicId: "rc-101", startedAt: "2026-12-01T08:00:00Z", title: "Morning" },
    { id: 102, publicId: "rc-102", startedAt: "2026-12-02T20:00:00Z", title: "Evening" },
  ],
  cells: [
    { rollCallId: 101, studentId: 1, markId: 1 },
    { rollCallId: 102, studentId: 1, markId: 1 },
    { rollCallId: 101, studentId: 2, markId: null },
    // Ben is not in Roll call 102.
  ],
  students: [person(1, "Ada", "Lovelace"), person(2, "Ben", "Franklin")],
  memberships: [],
  groups: [],
  marks,
  groupFilter: null,
  sort: "name",
  compare: (a, b) => a.localeCompare(b),
});

const period = { from: "2026-12-01", to: "2026-12-31" };

function setup(props: Partial<React.ComponentProps<typeof ReportClient>> = {}) {
  render(
    <ReportClient
      filters={{ period, titleId: null, groupId: null, groupPublicId: null, sort: "name" }}
      nowIso="2026-12-11T10:00:00Z"
      view="matrix"
      cycles={[]}
      titles={[{ id: 10, name: "Morning", position: 1, usualTime: null, retiredAt: null }]}
      groups={[{ id: 20, publicId: "g-20", name: "Year 5", color: null, kind: "group" }]}
      levels={{ lower: 75, upper: 90 }}
      hasRows
      sections={report.sections}
      headed={report.headed}
      overallAverage={null}
      matrix={report.matrix}
      rollCallRates={{}}
      selectedGroupName={null}
      selectedTitleName={null}
      summarySlot={<p>Summary</p>}
      {...props}
    />,
  );
  return userEvent.setup();
}

const cell = (student: string, rollCall: string) => screen.getByRole("button", { name: new RegExp(`^${student}, ${rollCall} `) });
const pressed = (el: HTMLElement) => el.getAttribute("aria-pressed");

async function edit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Edit" }));
  return screen.getByRole("toolbar", { name: "Select a cell to change its mark" });
}

beforeEach(() => {
  save.mockReset().mockResolvedValue({ ok: true, updatedCount: 1 });
  router.push.mockReset();
});

test("the legend sits inline above the matrix: each mark, unmarked, not in the Roll call, and the count", () => {
  setup();

  expect(screen.queryByRole("button", { name: "Legend" })).toBeNull();
  const legend = screen.getByRole("list", { name: "Legend" });
  expect(within(legend).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    "Present",
    "Absent",
    "lLate",
    "—Unmarked",
    "Not in this roll call",
  ]);
  expect(screen.getByText("2 roll calls")).toBeTruthy();
});

test("date headers name the short weekday", () => {
  setup();

  const headers = screen.getAllByRole("columnheader").filter((th) => th.getAttribute("scope") === "colgroup");
  expect(headers.map((th) => th.textContent)).toEqual(["Tue01/12", "Wed02/12"]);
});

test("a cell outside its Roll call looks unlike an unmarked one", () => {
  setup();

  const notIn = screen.getByText("Not in this roll call", { selector: "td .sr-only" }).closest("td")!;
  const unmarked = screen.getAllByText("Unmarked", { selector: "td .sr-only" })[0].closest("td")!;
  expect(notIn.className).toContain("report-matrix-not-in");
  expect(unmarked.className).not.toContain("report-matrix-not-in");
});

test("view mode has no cell buttons and no mark bar", () => {
  setup();

  expect(screen.queryByRole("toolbar")).toBeNull();
  expect(screen.queryByRole("button", { name: /^Ada Lovelace, / })).toBeNull();
});

test("Edit shows a named mark bar and one named button per cell, the newest Roll call's first one selected", async () => {
  const user = setup();
  const bar = await edit(user);

  expect(within(bar).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
    "Present (key P)",
    "Absent (key A)",
    "Late (key L)",
    "—Unmarked",
  ]);
  expect(
    screen
      .getAllByRole("button", { name: /^(Ada|Ben) / })
      .map((b) => [b.getAttribute("aria-label"), pressed(b), b.tabIndex]),
  ).toEqual([
    ["Ada Lovelace, Morning (01/12/2026): Present", "false", -1],
    ["Ada Lovelace, Evening (02/12/2026): Present", "true", 0],
    ["Ben Franklin, Morning (01/12/2026): Unmarked", "false", -1],
    ["Ben Franklin, Evening (02/12/2026): Not in this roll call", "false", -1],
  ]);
  expect(within(bar).getByRole("button", { name: "Present (key P)" }).getAttribute("aria-pressed")).toBe("true");
});

test("pressing a cell selects it, and the mark bar follows and changes it", async () => {
  const user = setup();
  const bar = await edit(user);

  await user.click(cell("Ben Franklin", "Morning"));
  expect(pressed(cell("Ben Franklin", "Morning"))).toBe("true");
  expect(pressed(cell("Ada Lovelace", "Evening"))).toBe("false");
  expect(pressed(within(bar).getByRole("button", { name: /Unmarked/ }))).toBe("true");

  await user.click(within(bar).getByRole("button", { name: "Absent (key A)" }));
  expect(cell("Ben Franklin", "Morning").getAttribute("aria-label")).toBe("Ben Franklin, Morning (01/12/2026): Absent (edited)");
  expect(pressed(within(bar).getByRole("button", { name: "Absent (key A)" }))).toBe("true");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save changes (1)" }).disabled).toBe(false);
});

test("the mark bar is off on a cell outside its Roll call, and stays reachable", async () => {
  const user = setup();
  const bar = await edit(user);

  await user.click(cell("Ben Franklin", "Evening"));
  const absent = within(bar).getByRole("button", { name: "Absent (key A)" });
  expect(absent.getAttribute("aria-disabled")).toBe("true");
  await user.click(absent);

  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save changes (0)" }).disabled).toBe(true);
});

test.each([
  { keys: "{ArrowLeft}", selected: ["Ada Lovelace", "Morning"], label: "Ada Lovelace, Morning (01/12/2026): Present" },
  { keys: "{ArrowDown}", selected: ["Ben Franklin", "Evening"], label: "Ben Franklin, Evening (02/12/2026): Not in this roll call" },
  { keys: "{Enter}", selected: ["Ben Franklin", "Evening"], label: "Ben Franklin, Evening (02/12/2026): Not in this roll call" },
  { keys: "a", selected: ["Ada Lovelace", "Evening"], label: "Ada Lovelace, Evening (02/12/2026): Absent (edited)" },
  { keys: "{Backspace}", selected: ["Ada Lovelace", "Evening"], label: "Ada Lovelace, Evening (02/12/2026): Unmarked (edited)" },
  { keys: " ", selected: ["Ada Lovelace", "Evening"], label: "Ada Lovelace, Evening (02/12/2026): Absent (edited)" },
  { keys: "{ArrowDown}l", selected: ["Ben Franklin", "Evening"], label: "Ben Franklin, Evening (02/12/2026): Not in this roll call" },
  { keys: "{ArrowDown}{ArrowLeft}l", selected: ["Ben Franklin", "Morning"], label: "Ben Franklin, Morning (01/12/2026): Late (edited)" },
  { keys: "{Home}", selected: ["Ada Lovelace", "Morning"], label: "Ada Lovelace, Morning (01/12/2026): Present" },
  { keys: "{ArrowLeft}{End}", selected: ["Ada Lovelace", "Evening"], label: "Ada Lovelace, Evening (02/12/2026): Present" },
  { keys: "{Control>}{End}{/Control}", selected: ["Ben Franklin", "Evening"], label: "Ben Franklin, Evening (02/12/2026): Not in this roll call" },
  { keys: "{ArrowDown}{Control>}{Home}{/Control}", selected: ["Ada Lovelace", "Morning"], label: "Ada Lovelace, Morning (01/12/2026): Present" },
  { keys: "{PageDown}", selected: ["Ben Franklin", "Evening"], label: "Ben Franklin, Evening (02/12/2026): Not in this roll call" },
])("the grid's keys still work on its cells: $keys", async ({ keys, selected, label }) => {
  const user = setup();
  await edit(user);
  await waitFor(() => expect(document.activeElement).toBe(cell("Ada Lovelace", "Evening")));

  await user.keyboard(keys);

  const now = cell(selected[0], selected[1]);
  expect(now.getAttribute("aria-label")).toBe(label);
  expect(pressed(now)).toBe("true");
  expect(now.tabIndex).toBe(0);
  await waitFor(() => expect(document.activeElement).toBe(now));
  expect(screen.getAllByRole("button", { name: /^(Ada|Ben) /, pressed: true })).toHaveLength(1);
});

test("the matrix is a grid with one Tab stop while editing, and a plain table while viewing", async () => {
  const user = setup();
  expect(screen.queryByRole("grid")).toBeNull();
  expect(screen.getByRole("table")).toBeTruthy();

  await edit(user);
  const grid = screen.getByRole("grid");
  expect(within(grid).getAllByRole("button", { name: /^(Ada|Ben) / }).filter((b) => b.tabIndex === 0)).toHaveLength(1);

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("grid")).toBeNull();
});

test("right to left, ArrowLeft moves to the newer Roll call", async () => {
  document.documentElement.dir = "rtl";
  try {
    const user = setup();
    await edit(user);
    await user.click(cell("Ada Lovelace", "Morning"));
    await user.keyboard("{ArrowLeft}");
    await waitFor(() => expect(document.activeElement).toBe(cell("Ada Lovelace", "Evening")));
    expect(pressed(cell("Ada Lovelace", "Evening"))).toBe("true");
  } finally {
    document.documentElement.dir = "";
  }
});

test("Escape on a cell leaves Edit mode when nothing is pending", async () => {
  const user = setup();
  await edit(user);
  await waitFor(() => expect(document.activeElement).toBe(cell("Ada Lovelace", "Evening")));

  await user.keyboard("{Escape}");

  expect(screen.queryByRole("toolbar")).toBeNull();
  expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
});

test.each([
  { answer: "Keep editing", editing: true },
  { answer: "Discard changes", editing: false },
])("Cancel with pending changes asks first: $answer", async ({ answer, editing }) => {
  const user = setup();
  await edit(user);
  await waitFor(() => expect(document.activeElement).toBe(cell("Ada Lovelace", "Evening")));
  await user.keyboard("a");

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  const question = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
  await waitFor(() => expect(document.activeElement).toBe(within(question).getByRole("button", { name: "Keep editing" })));
  await user.click(within(question).getByRole("button", { name: answer }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByRole("toolbar") !== null).toBe(editing);
  if (editing) expect(screen.getByRole("button", { name: "Save changes (1)" })).toBeTruthy();
});

test("Save lists the changes; Back to editing saves nothing, Confirm saves them", async () => {
  const user = setup();
  await edit(user);
  await waitFor(() => expect(document.activeElement).toBe(cell("Ada Lovelace", "Evening")));
  await user.keyboard("a");
  const opener = screen.getByRole("button", { name: "Save changes (1)" });

  await user.click(opener);
  let confirm = await screen.findByRole("dialog", { name: "Save report changes" });
  expect(within(confirm).getByText("Ada Lovelace")).toBeTruthy();
  await user.click(within(confirm).getByRole("button", { name: "Back to editing" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(save).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(opener);

  await user.click(opener);
  confirm = await screen.findByRole("dialog", { name: "Save report changes" });
  await user.click(within(confirm).getByRole("button", { name: "Confirm & save" }));

  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0][0]).toEqual([{ rollCallId: 102, studentId: 1, expectedMarkId: 1, markId: 2 }]);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByRole("toolbar")).toBeNull();
});

test("the page's shortcut keys are off while a dialog is open over it", async () => {
  const user = setup();
  await edit(user);
  await waitFor(() => expect(document.activeElement).toBe(cell("Ada Lovelace", "Evening")));
  await user.keyboard("a");

  await user.click(screen.getByRole("button", { name: "Filters & sort" }));
  await screen.findByRole("dialog", { name: "Filters & sort" });
  fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
  expect(screen.getByRole("button", { name: "Save changes (1)" })).toBeTruthy();

  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("toolbar")).toBeTruthy();
  fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
  expect(screen.getByRole("button", { name: "Save changes (0)" })).toBeTruthy();
});

test("the filters dialog names its controls and shows the current sort, view and title", async () => {
  const user = setup();
  const opener = screen.getByRole("button", { name: "Filters & sort" });

  await user.click(opener);
  const dialog = await screen.findByRole("dialog", { name: "Filters & sort" });

  const checked = (name: string) =>
    within(within(dialog).getByRole("radiogroup", { name }))
      .getAllByRole("radio")
      .map((r) => [r.textContent, r.getAttribute("aria-checked")]);
  expect(checked("Sort by")).toEqual([
    ["Name", "true"],
    ["Attendance rate", "false"],
  ]);
  expect(checked("View")).toEqual([
    ["Table", "true"],
    ["Summary", "false"],
  ]);
  expect(within(dialog).getByRole("combobox", { name: "Roll call title" }).textContent).toBe("All titles");
  expect(within(dialog).getByRole<HTMLInputElement>("textbox", { name: "From" }).value).toBe("01/12/2026");
  expect(within(dialog).getByRole<HTMLInputElement>("textbox", { name: "To" }).value).toBe("31/12/2026");
  expect(within(within(dialog).getByRole("group", { name: "Quick filters" })).getAllByRole("button", { pressed: false })).toHaveLength(4);

  await user.click(within(dialog).getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(opener);
});

test.each([
  { control: "radio", name: "Attendance rate", param: "sort=rate" },
  { control: "radio", name: "Summary", param: "view=summary" },
  { control: "button", name: "Today", param: "from=" },
])("choosing $name goes to a URL with $param", async ({ control, name, param }) => {
  const user = setup();

  await user.click(screen.getByRole("button", { name: "Filters & sort" }));
  const dialog = await screen.findByRole("dialog", { name: "Filters & sort" });
  await user.click(within(dialog).getByRole(control, { name }));

  expect(router.push).toHaveBeenCalledOnce();
  expect(router.push.mock.calls[0][0]).toContain(param);
});

test("quick ranges set this month and, while a Cycle covers today, this Cycle in one tap", async () => {
  const user = setup({ cycles: [{ id: 7, firstDay: "2026-12-05", lastDay: "2027-01-04" }] });

  // The month differs from the default period (the Cycle), so the button also counts one setting.
  await user.click(screen.getByRole("button", { name: /^Filters & sort/ }));
  const dialog = await screen.findByRole("dialog", { name: "Filters & sort" });
  const quick = within(within(dialog).getByRole("group", { name: "Quick filters" }));
  expect(quick.getByRole("button", { name: "This month" }).getAttribute("aria-pressed")).toBe("true");

  await user.click(quick.getByRole("button", { name: "This cycle", pressed: false }));

  expect(router.push).toHaveBeenCalledOnce();
  expect(router.push.mock.calls[0][0]).toContain("from=2026-12-05&to=2027-01-04");
});

test("without a Cycle covering today there is no this Cycle quick range", async () => {
  const user = setup();

  await user.click(screen.getByRole("button", { name: "Filters & sort" }));
  const dialog = await screen.findByRole("dialog", { name: "Filters & sort" });
  expect(within(dialog).queryByRole("button", { name: "This cycle" })).toBeNull();
});

test("picking a title goes to a URL with it", async () => {
  const user = setup();

  await user.click(screen.getByRole("button", { name: "Filters & sort" }));
  const dialog = await screen.findByRole("dialog", { name: "Filters & sort" });
  await user.click(within(dialog).getByRole("combobox", { name: "Roll call title" }));
  await user.click(await screen.findByRole("option", { name: "Morning" }));

  expect(router.push).toHaveBeenCalledOnce();
  expect(router.push.mock.calls[0][0]).toContain("title=10");
});

test("an active setting is a pill whose named cross puts it back", async () => {
  const user = setup({ filters: { period, titleId: null, groupId: null, groupPublicId: null, sort: "rate" } });

  await user.click(screen.getByRole("button", { name: "Remove Sorted by Attendance rate" }));

  expect(router.push).toHaveBeenCalledOnce();
  expect(router.push.mock.calls[0][0]).not.toContain("sort=");
});

test("a filter change with pending edits asks before it navigates", async () => {
  const user = setup();
  await edit(user);
  await waitFor(() => expect(document.activeElement).toBe(cell("Ada Lovelace", "Evening")));
  await user.keyboard("a");

  await user.click(screen.getByRole("button", { name: "Filters & sort" }));
  await user.click(within(await screen.findByRole("dialog", { name: "Filters & sort" })).getByRole("radio", { name: "Attendance rate" }));
  expect(router.push).not.toHaveBeenCalled();
  const question = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
  await user.click(within(question).getByRole("button", { name: "Discard changes" }));

  expect(router.push).toHaveBeenCalledOnce();
  expect(router.push.mock.calls[0][0]).toContain("sort=rate");
});

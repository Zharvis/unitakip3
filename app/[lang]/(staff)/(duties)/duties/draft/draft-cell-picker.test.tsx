import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { DutyPlanStudent } from "@/modules/duties/plans-model";
import type { CoverageSummary } from "@/modules/duties/workspace-model";
import { DraftCellPicker } from "./draft-cell-picker";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const duty = (id: number, code: string, name: string, extra: Partial<DutyType> = {}): DutyType => ({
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
  ...extra,
});
const DUTIES = [duty(1, "KIT", "Kitchen"), duty(2, "HAL", "Hallway"), duty(3, "GAR", "Garden")];
const RETIRED = duty(9, "OLD", "Old duty", { retiredAt: "2026-01-01T00:00:00Z" });

const student = (id: number, firstName: string, isActive = true): DutyPlanStudent => ({
  id,
  firstName,
  lastName: "Lovelace",
  isActive,
  groupIds: [],
});

const coverage = (dutyTypes: readonly DutyType[]): CoverageSummary => ({
  rows: [],
  totalDutyTypes: dutyTypes.filter((d) => d.retiredAt === null).length,
  coveredCount: 0,
  unassignedCount: 0,
  inactiveStudentCount: 0,
  gapCount: 0,
  retired: [],
  reps: [],
});

/** Whether the picker is a sheet (a phone) or a popover on its cell (a desktop). */
const screenIs = (phone: boolean) =>
  vi.stubGlobal("matchMedia", () => ({ matches: phone, addEventListener() {}, removeEventListener() {} }));

beforeEach(() => screenIs(false));
afterEach(() => vi.unstubAllGlobals());

type Props = Partial<React.ComponentProps<typeof DraftCellPicker>>;

function setup(props: Props = {}) {
  const onSave = vi.fn();
  const onStepRow = vi.fn();
  const onClose = vi.fn();
  const dutyTypes = props.dutyTypes ?? DUTIES;

  function Page() {
    const [cell, setCell] = useState<HTMLElement | null>(null);
    return (
      <main>
        <button ref={setCell}>cell</button>
        <button>elsewhere</button>
        {cell && (
          <DraftCellPicker
            student={student(1, "Ada")}
            currentDutyIds={[]}
            dutyTypes={dutyTypes}
            coverage={coverage(dutyTypes)}
            fairnessMap={new Map()}
            anchorEl={cell}
            onSave={onSave}
            onStepRow={onStepRow}
            onClose={onClose}
            {...props}
          />
        )}
      </main>
    );
  }
  render(<Page />);
  return { onSave, onStepRow, onClose, user: userEvent.setup() };
}

const search = () => screen.findByRole<HTMLInputElement>("combobox", { name: "Filter duties" });
const optionCodes = () => screen.getAllByRole("option").map((o) => o.textContent?.slice(0, 3));

test("the popover is named after the Student, focuses the search and lists the active Duties", async () => {
  setup({ dutyTypes: [...DUTIES, RETIRED] });

  const dialog = await screen.findByRole("dialog", { name: "Assign duty for Ada Lovelace" });
  const input = await search();
  await waitFor(() => expect(document.activeElement).toBe(input));
  expect(optionCodes()).toEqual(["KIT", "HAL", "GAR"]);
  expect(within(dialog).getByRole("button", { name: "Close" })).toBeTruthy();
  expect(within(dialog).getByRole("button", { name: "Multiple" }).getAttribute("aria-pressed")).toBe("false");
});

test("typing filters the Duties; no match says so", async () => {
  const { user } = setup();
  await user.type(await search(), "gar");
  expect(optionCodes()).toEqual(["GAR"]);

  await user.type(await search(), "zzz");
  expect(screen.queryAllByRole("option")).toEqual([]);
  expect(screen.getByText("No duties match your filter.")).toBeTruthy();
});

test("Enter assigns the highlighted Duty and advances to the next row", async () => {
  const { user, onSave } = setup();
  const input = await search();
  await waitFor(() => expect(document.activeElement).toBe(input));

  await user.keyboard("{ArrowDown}{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith([2], { advanceRow: 1 });
});

test("a click assigns the Duty and closes; a retired Duty the Student holds is kept", async () => {
  const { user, onSave } = setup({ dutyTypes: [...DUTIES, RETIRED], currentDutyIds: [9, 1] });
  await search();

  expect(screen.getByRole("option", { name: /Kitchen.*Assigned$/ })).toBeTruthy();
  await user.click(screen.getByRole("option", { name: /Garden/ }));
  expect(onSave).toHaveBeenCalledExactlyOnceWith([9, 3], { close: true });
});

test("Multiple toggles Duties without closing, by click and by Enter", async () => {
  const { user, onSave } = setup({ currentDutyIds: [1] });
  const input = await search();

  const multiple = screen.getByRole("button", { name: "Multiple" });
  await user.click(multiple);
  expect(multiple.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("Click duties to toggle multiple assignments.")).toBeTruthy();

  await user.click(screen.getByRole("option", { name: /Garden/ }));
  expect(onSave).toHaveBeenLastCalledWith([1, 3], { close: false });

  // The pointer left the highlight on Garden.
  await user.click(input);
  await user.keyboard("{Enter}");
  expect(onSave).toHaveBeenCalledTimes(2);
  expect(onSave).toHaveBeenLastCalledWith([1, 3], { close: false });
});

test("Clear removes every Duty and closes; it is disabled with nothing to clear", async () => {
  const { user, onSave } = setup({ currentDutyIds: [1, 2] });
  await search();
  await user.click(screen.getByRole("button", { name: "Clear (-)" }));
  expect(onSave).toHaveBeenCalledExactlyOnceWith([], { close: true });
});

test("Clear is disabled while the Student has no Duty", async () => {
  setup();
  await search();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Clear (-)" }).disabled).toBe(true);
});

test("a kept Duty can be removed on its own", async () => {
  const { user, onSave } = setup({ dutyTypes: [...DUTIES, RETIRED], currentDutyIds: [9, 1] });
  await search();
  await user.click(screen.getByRole("button", { name: "Remove Old duty" }));
  expect(onSave).toHaveBeenCalledExactlyOnceWith([1], { close: false });
});

test.each<[string, string, string, boolean]>([
  ["Escape in the empty search", "", "{Escape}", true],
  ["Escape with a filter typed", "gar", "{Escape}", true],
])("%s closes the picker and asks for focus back on the cell", async (_, typed, keys, restoreFocus) => {
  const { user, onClose } = setup();
  const input = await search();
  await waitFor(() => expect(document.activeElement).toBe(input));
  if (typed) await user.keyboard(typed);

  await user.keyboard(keys);
  expect(onClose).toHaveBeenCalledExactlyOnceWith(restoreFocus);
});

test("the Close button closes with focus back on the cell; a press elsewhere closes without", async () => {
  const { user, onClose } = setup();
  await search();

  await user.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenLastCalledWith(true);

  onClose.mockClear();
  await user.click(screen.getByRole("button", { name: "elsewhere" }));
  expect(onClose).toHaveBeenCalledWith(false);
});

test("a press on the picker's own cell leaves closing to the cell's click", async () => {
  const { user, onClose } = setup();
  await search();
  await user.click(screen.getByRole("button", { name: "cell" }));
  expect(onClose).not.toHaveBeenCalled();
});

test("Tab moves through the picker's controls and steps to the next row after the last one", async () => {
  const { user, onStepRow } = setup({ currentDutyIds: [1] });
  const input = await search();
  await waitFor(() => expect(document.activeElement).toBe(input));

  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Multiple" }));
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Clear (-)" }));
  expect(onStepRow).not.toHaveBeenCalled();

  await user.tab();
  expect(onStepRow).toHaveBeenCalledExactlyOnceWith(1);
});

test("Shift+Tab before the first control steps to the previous row", async () => {
  const { user, onStepRow } = setup();
  const input = await search();
  await waitFor(() => expect(document.activeElement).toBe(input));

  await user.tab({ shift: true });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close" }));
  expect(onStepRow).not.toHaveBeenCalled();
  await user.tab({ shift: true });
  expect(onStepRow).toHaveBeenCalledExactlyOnceWith(-1);
});

test("an inactive Student can only be cleared", async () => {
  const { user, onSave } = setup({ student: student(2, "Grace", false), currentDutyIds: [1], inactiveNote: "Inactive here." });

  const dialog = await screen.findByRole("dialog", { name: "Assign duty for Grace Lovelace" });
  await waitFor(() => expect(document.activeElement).toBe(dialog));
  expect(screen.getByRole("alert").textContent).toBe("Inactive here.");
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByRole("option")).toBeNull();

  await user.click(screen.getByRole("button", { name: "Remove Kitchen" }));
  expect(onSave).toHaveBeenLastCalledWith([], { close: false });
  await user.click(screen.getByRole("button", { name: "Clear (-)" }));
  expect(onSave).toHaveBeenLastCalledWith([], { close: true });
});

test("on a phone it is a sheet: focus starts in the search, Tab stays inside, Escape closes", async () => {
  screenIs(true);
  const { user, onClose, onStepRow } = setup({ currentDutyIds: [1] });

  await screen.findByRole("dialog", { name: "Assign duty for Ada Lovelace" });
  const input = await search();
  await waitFor(() => expect(document.activeElement).toBe(input));

  await user.tab();
  await user.tab();
  await user.tab();
  expect(onStepRow).not.toHaveBeenCalled();

  await user.click(input);
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledWith(true);
});

test("on a phone a tap assigns and moves the sheet to the next Student, who it names; Done closes", async () => {
  screenIs(true);
  const onSave = vi.fn();
  const onClose = vi.fn();
  const students = [student(1, "Ada"), student(2, "Grace"), student(3, "Linus")];
  const user = userEvent.setup();

  function Page() {
    const [index, setIndex] = useState(0);
    return (
      <DraftCellPicker
        student={students[index]}
        position={{ index, total: students.length }}
        currentDutyIds={[]}
        dutyTypes={DUTIES}
        coverage={coverage(DUTIES)}
        fairnessMap={new Map()}
        anchorEl={null}
        onSave={(ids, options) => {
          onSave(ids, options);
          if (options.advanceRow) setIndex((i) => i + options.advanceRow!);
        }}
        onStepRow={(delta) => setIndex((i) => i + delta)}
        onClose={onClose}
      />
    );
  }
  render(<Page />);

  const sheet = await screen.findByRole("dialog", { name: "Assign duty for Ada Lovelace" });
  expect(within(sheet).getByText("Student 1 of 3")).toBeTruthy();

  await user.click(screen.getByRole("option", { name: /Hallway/ }));
  expect(onSave).toHaveBeenCalledExactlyOnceWith([2], { advanceRow: 1 });
  expect(onClose).not.toHaveBeenCalled();
  // The same sheet, now on the next Student.
  expect(screen.getByRole("dialog", { name: "Assign duty for Grace Lovelace" })).toBe(sheet);
  expect(within(sheet).getByText("Student 2 of 3")).toBeTruthy();

  // Skipping a Student and going back are a tap each.
  await user.click(within(sheet).getByRole("button", { name: "Next student" }));
  expect(within(sheet).getByText("Student 3 of 3")).toBeTruthy();
  await user.click(within(sheet).getByRole("button", { name: "Previous student" }));
  expect(within(sheet).getByText("Student 2 of 3")).toBeTruthy();

  await user.click(within(sheet).getByRole("button", { name: "Done" }));
  expect(onClose).toHaveBeenCalledExactlyOnceWith(true);
});

test.each([false, true])("the two numbers on each Duty are labelled above the list (phone: %s)", async (phone) => {
  screenIs(phone);
  setup();
  await search();
  const dialog = screen.getByRole("dialog");
  // Seen, not only heard: a visible heading over each column of numbers.
  for (const label of ["This period", "In draft"]) {
    expect(within(dialog).getByText(label).closest('[aria-hidden="true"]')).not.toBeNull();
  }
});

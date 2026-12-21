import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { CoverageSummary } from "@/modules/duties/workspace-model";
import { CoveragePanel } from "./coverage-panel";

const { retireDutyType } = vi.hoisted(() => ({
  retireDutyType: vi.fn<(prev: unknown, form: FormData) => Promise<{ ok: boolean }>>(async () => ({ ok: true })),
}));
vi.mock("@/modules/duties/settings/actions", () => ({ retireDutyType }));

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const duty = (id: number, code: string, name: string, retiredAt: string | null = null): DutyType => ({
  id,
  code,
  name,
  description: null,
  kind: "duty",
  areaId: 1,
  areaName: "House",
  areaPosition: 0,
  position: id,
  retiredAt,
});
const COVERAGE: CoverageSummary = {
  rows: [
    { dutyType: duty(1, "KIT", "Kitchen"), activeCount: 2, inactiveCount: 0, isUnassigned: false },
    { dutyType: duty(2, "HAL", "Hallway"), activeCount: 0, inactiveCount: 0, isUnassigned: true },
  ],
  totalDutyTypes: 2,
  coveredCount: 1,
  unassignedCount: 1,
  inactiveStudentCount: 0,
  gapCount: 1,
  retired: [duty(3, "WIN", "Winter yard", "2026-03-01T00:00:00Z")],
  reps: [],
};

function setup(highlightedDutyTypeId: number | null) {
  const onToggleHighlight = vi.fn();
  const onClearHighlight = vi.fn();
  render(
    <CoveragePanel
      coverage={COVERAGE}
      highlightedDutyTypeId={highlightedDutyTypeId}
      onToggleHighlight={onToggleHighlight}
      onClearHighlight={onClearHighlight}
    />,
  );
  return { onToggleHighlight, onClearHighlight, user: userEvent.setup() };
}

test("each Duty is a toggle, pressed while it is the highlighted one", async () => {
  const { user, onToggleHighlight } = setup(1);
  const kitchen = screen.getByRole("button", { name: /Kitchen/ });
  const hallway = screen.getByRole("button", { name: /Hallway/ });
  expect(kitchen.getAttribute("aria-pressed")).toBe("true");
  expect(hallway.getAttribute("aria-pressed")).toBe("false");

  await user.click(hallway);
  expect(onToggleHighlight).toHaveBeenLastCalledWith(2);
  kitchen.focus();
  await user.keyboard(" ");
  expect(onToggleHighlight).toHaveBeenLastCalledWith(1);
  expect(onToggleHighlight).toHaveBeenCalledTimes(2);
});

test("the highlight can be cleared from its banner, which shows only while one is set", async () => {
  const { user, onClearHighlight } = setup(1);
  await user.click(screen.getByRole("button", { name: "Clear highlight" }));
  expect(onClearHighlight).toHaveBeenCalledTimes(1);
});

test("without a highlight there is nothing to clear", () => {
  setup(null);
  expect(screen.queryByRole("button", { name: "Clear highlight" })).toBeNull();
});

function renderWithAddFair(disabledHint: string | null) {
  const onAdd = vi.fn();
  render(
    <CoveragePanel
      coverage={COVERAGE}
      highlightedDutyTypeId={null}
      onToggleHighlight={vi.fn()}
      addFair={{ onAdd, disabledHint }}
    />,
  );
  return { onAdd, user: userEvent.setup(), plus: screen.getByRole("button", { name: "Add a student fairly to Hallway" }) };
}

test("each Duty's + adds a Student to that Duty", async () => {
  const { onAdd, user, plus } = renderWithAddFair(null);
  await user.click(plus);
  expect(onAdd).toHaveBeenCalledExactlyOnceWith(2);
});

test("the + is disabled, with its hint, when it can't add anyone", async () => {
  const { onAdd, user, plus } = renderWithAddFair("Every active student already has a duty.");
  await user.click(plus);
  expect(plus.getAttribute("aria-disabled")).toBe("true");
  expect(onAdd).not.toHaveBeenCalled();
  plus.focus();
  expect((await screen.findByRole("tooltip")).textContent).toBe("Every active student already has a duty.");
});

test("Reps sit under their own heading with how many hold each, and get no +", () => {
  const rep = (id: number, code: string, name: string): DutyType => ({
    ...duty(id, code, name),
    kind: "rep",
    areaId: null,
    areaName: null,
    areaPosition: null,
  });
  render(
    <CoveragePanel
      coverage={{
        ...COVERAGE,
        reps: [
          { dutyType: rep(5, "FR", "Floor rep"), activeCount: 0, inactiveCount: 0, isUnassigned: true },
          { dutyType: rep(6, "CR", "Class rep"), activeCount: 1, inactiveCount: 0, isUnassigned: false },
        ],
      }}
      highlightedDutyTypeId={null}
      onToggleHighlight={vi.fn()}
      addFair={{ onAdd: vi.fn(), disabledHint: null }}
    />,
  );
  const reps = within(screen.getByRole("region", { name: "Reps" }));
  expect(reps.getAllByRole("button").map((b) => b.textContent)).toEqual(["FRFloor rep0", "CRClass rep1"]);
  expect(reps.getByLabelText("1 student")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Add a student fairly to (Floor|Class) rep/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Add a student fairly to Hallway" })).toBeTruthy();
});

test("without addFair there is no +", () => {
  setup(null);
  expect(screen.queryByRole("button", { name: /^Add a student fairly/ })).toBeNull();
});

function renderPanel(retire?: { counts: Record<number, { active: number; draft: number }> }) {
  render(
    <CoveragePanel coverage={COVERAGE} highlightedDutyTypeId={null} onToggleHighlight={vi.fn()} retire={retire} />,
  );
  return userEvent.setup();
}

const sentForms = () => retireDutyType.mock.calls.map(([, form]) => Object.fromEntries(form));

test("retired Duty types sit in a collapsed Retired list, without actions for staff who aren't Facility admins", async () => {
  const user = renderPanel();
  expect(screen.queryByText("Winter yard")).toBeNull();

  await user.click(screen.getByRole("button", { name: /Retired/ }));

  expect(screen.getByText("Winter yard")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Bring back/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Retire / })).toBeNull();
});

test("a Facility admin retires a Duty type from its row after the same confirmation as in Administration", async () => {
  retireDutyType.mockClear();
  const user = renderPanel({ counts: { 1: { active: 3, draft: 2 } } });

  await user.click(screen.getByRole("button", { name: "Retire Kitchen" }));
  const dialog = await screen.findByRole("alertdialog", { name: "Retire duty type?" });
  expect(dialog.textContent).toMatch(/This will remove 3 active assignments and 2 draft assignments\./);
  await user.click(within(dialog).getByRole("button", { name: "Retire" }));

  await waitFor(() => expect(sentForms()).toEqual([{ id: "1", retired: "true" }]));
});

test("a Facility admin brings a retired Duty type back from the Retired list", async () => {
  retireDutyType.mockClear();
  const user = renderPanel({ counts: {} });

  await user.click(screen.getByRole("button", { name: /Retired/ }));
  await user.click(screen.getByRole("button", { name: "Bring back Winter yard" }));

  await waitFor(() => expect(sentForms()).toEqual([{ id: "3", retired: "false" }]));
});

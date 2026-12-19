import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { FloatingActionButton, PageActionsProvider } from "@/components/page-actions";
import type { ActionState } from "@/lib/action";
import { StartPlanMenu, StartPlanPageAction } from "./start-round-button";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n(), useAppPath: () => "/duties" };
});

const { sent } = vi.hoisted(() => ({ sent: [] as Record<string, FormDataEntryValue>[] }));
vi.mock("./actions", () => ({
  startDraft: async (_: ActionState, form: FormData): Promise<ActionState> => {
    sent.push(Object.fromEntries(form));
    return null;
  },
}));
beforeEach(() => void (sent.length = 0));

const latest = { id: 7, label: "Winter (#7)" };

test.each([
  ["Empty plan", {}],
  ["From the last plan: Winter (#7)", { copyFromPlanId: "7" }],
])("Start new plan offers %s", async (choice, form) => {
  const user = userEvent.setup();
  render(<StartPlanMenu latest={latest} />);
  await user.click(screen.getByRole("button", { name: "Start new plan" }));
  await user.click(await screen.findByRole("menuitem", { name: choice }));
  await waitFor(() => expect(sent).toEqual([form]));
});

test("with no plan yet, Start new plan starts an empty one at once", async () => {
  const user = userEvent.setup();
  render(<StartPlanMenu latest={null} />);
  await user.click(screen.getByRole("button", { name: "Start new plan" }));
  expect(screen.queryByRole("menu")).toBeNull();
  await waitFor(() => expect(sent).toEqual([{}]));
});

test.each([
  ["Empty plan", {}],
  ["From the last plan: Winter (#7)", { copyFromPlanId: "7" }],
])("on a phone, the floating button asks first and offers %s", async (choice, form) => {
  const user = userEvent.setup();
  render(
    <PageActionsProvider>
      <StartPlanPageAction latest={latest} />
      <FloatingActionButton />
    </PageActionsProvider>,
  );
  await user.click(await screen.findByRole("button", { name: "Start new plan" }));
  const dialog = await screen.findByRole("dialog", { name: "Start new plan" });
  await user.click(within(dialog).getByRole("button", { name: choice }));
  await waitFor(() => expect(sent).toEqual([form]));
});

test("on a phone with no plan yet, the floating button starts an empty plan", async () => {
  const user = userEvent.setup();
  render(
    <PageActionsProvider>
      <StartPlanPageAction latest={null} />
      <FloatingActionButton />
    </PageActionsProvider>,
  );
  await user.click(await screen.findByRole("button", { name: "Start new plan" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(sent).toEqual([{}]));
});

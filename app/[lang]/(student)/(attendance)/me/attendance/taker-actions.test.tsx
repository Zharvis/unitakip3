import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { FloatingActionButton, PageActionsProvider } from "@/components/page-actions";
import type { ActionState } from "@/lib/action";
import { TakerActions } from "./taker-actions-slot";

const { requireStudent, createRollCall, titles } = vi.hoisted(() => ({
  requireStudent: vi.fn(),
  createRollCall: vi.fn<(titleId: number) => Promise<ActionState>>(),
  titles: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ href, ...props }: React.ComponentProps<"a">) => <a href={href} {...props} />,
}));
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n(), useAppPath: () => "/me/attendance" };
});
vi.mock("@/lib/auth", () => ({ requireStudent }));
vi.mock("@/app/[lang]/(staff)/(attendance)/attendance/actions", () => ({ createRollCall, usedTodayRollCalls: async () => ({ rollCalls: [] }) }));
vi.mock("@/modules/attendance/lists", () => ({ titles }));

function studentViewer(rollCallTaker: boolean) {
  return {
    supabase: {},
    studentId: 1,
    user: {
      id: "u1",
      email: "s@example.com",
      fullName: "Ada Student",
      role: "student" as const,
      facilityId: 1,
      facilityName: "Test Facility",
      facilityActive: true,
      studentId: 1,
      rollCallTaker,
    },
  };
}

async function renderTakerActions(rollCallTaker: boolean) {
  requireStudent.mockResolvedValue(studentViewer(rollCallTaker));
  const node = await TakerActions();
  render(
    <PageActionsProvider>
      {node}
      <FloatingActionButton />
    </PageActionsProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  requireStudent.mockReset();
  createRollCall.mockReset().mockResolvedValue(null);
  titles.mockReset().mockResolvedValue([
    { id: 10, name: "Morning", position: 0, usualTime: null, retiredAt: null },
    { id: 11, name: "Evening", position: 1, usualTime: null, retiredAt: null },
  ]);
});

test("a regular student account sees no floating action button", async () => {
  await renderTakerActions(false);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});

test("a roll call taker sees the floating Actions button with New roll call as main action and Roll calls second", async () => {
  const user = await renderTakerActions(true);

  await user.click(await screen.findByRole("button", { name: "Actions" }));
  const items = await screen.findAllByRole("menuitem");
  expect(items.map((item) => item.textContent)).toEqual(["Roll calls", "New roll call"]);
  expect(items[0].getAttribute("href")).toBe("/attendance");
});

test("New roll call opens the title picker: confirming starts under the picked title, Cancel starts nothing", async () => {
  const user = await renderTakerActions(true);

  await user.click(await screen.findByRole("button", { name: "Actions" }));
  await user.click(await screen.findByRole("menuitem", { name: "New roll call" }));
  let picker = await screen.findByRole("dialog", { name: "New roll call" });
  await user.click(within(picker).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(createRollCall).not.toHaveBeenCalled();

  await user.click(await screen.findByRole("button", { name: "Actions" }));
  await user.click(await screen.findByRole("menuitem", { name: "New roll call" }));
  picker = await screen.findByRole("dialog", { name: "New roll call" });
  await user.click(within(picker).getByRole("radio", { name: "Evening" }));
  await user.click(within(picker).getByRole("button", { name: "Start roll call" }));

  await waitFor(() => expect(createRollCall).toHaveBeenCalledExactlyOnceWith(11));
});

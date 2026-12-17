import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { FloatingActionButton, PageActionsProvider } from "@/components/page-actions";
import type { ActionState } from "@/lib/action";
import { TakerActions } from "./taker-actions-slot";

const { requireStudent, createRollCall } = vi.hoisted(() => ({
  requireStudent: vi.fn(),
  createRollCall: vi.fn<() => Promise<ActionState>>(),
}));

vi.mock("next/link", () => ({
  default: ({ href, ...props }: React.ComponentProps<"a">) => <a href={href} {...props} />,
}));
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n(), useAppPath: () => "/me/attendance" };
});
vi.mock("@/lib/auth", () => ({ requireStudent }));
vi.mock("@/app/[lang]/(roll-calls)/(attendance)/attendance/actions", () => ({ createRollCall }));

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

test("pressing New roll call starts a roll call and ignores repeat presses while pending", async () => {
  let finish!: (value: ActionState) => void;
  createRollCall.mockReturnValue(new Promise<ActionState>((resolve) => {
    finish = resolve;
  }));
  const user = await renderTakerActions(true);

  await user.click(await screen.findByRole("button", { name: "Actions" }));
  await user.click(await screen.findByRole("menuitem", { name: "New roll call" }));
  await waitFor(() => expect(createRollCall).toHaveBeenCalledOnce());

  await user.click(await screen.findByRole("button", { name: "Actions" }));
  await user.click(await screen.findByRole("menuitem", { name: "New roll call" }));
  await waitFor(() => expect(screen.queryByRole("menuitem")).toBeNull());
  await new Promise((r) => setTimeout(r, 10));
  expect(createRollCall).toHaveBeenCalledOnce();

  await act(async () => {
    finish(null);
  });
});

test("shows an error toast if starting a roll call fails", async () => {
  createRollCall.mockResolvedValue({ error: { key: "errors.generic" } });
  const user = await renderTakerActions(true);

  await user.click(await screen.findByRole("button", { name: "Actions" }));
  await user.click(await screen.findByRole("menuitem", { name: "New roll call" }));

  expect(await screen.findByText("Something went wrong.")).toBeTruthy();
});

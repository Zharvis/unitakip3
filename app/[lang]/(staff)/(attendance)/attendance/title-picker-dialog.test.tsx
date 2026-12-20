import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import type { TodayRollCall } from "@/modules/attendance/roll-calls";
import { TitlePickerDialog } from "./title-picker-dialog";

const { usedTodayRollCalls } = vi.hoisted(() => ({ usedTodayRollCalls: vi.fn<() => Promise<{ rollCalls?: TodayRollCall[] }>>() }));

vi.mock("./actions", () => ({ usedTodayRollCalls }));
vi.mock("next/link", () => ({
  default: ({ href, ...props }: React.ComponentProps<"a">) => <a href={href} {...props} />,
}));
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const titles = [{ id: 10, name: "Morning", usualTime: null, retiredAt: null }];
const morningToday: TodayRollCall = {
  titleId: 10,
  canOpen: true,
  publicId: "abc123",
  status: "open",
  startedBy: "Ayşe",
  startedAt: "2026-03-02T06:31:00Z",
};

beforeEach(() => {
  usedTodayRollCalls.mockReset();
});

function setup() {
  const onConfirm = vi.fn<(titleId: number) => Promise<ActionState>>().mockResolvedValue(null);
  render(<TitlePickerDialog heading="New roll call" titles={titles} onConfirm={onConfirm} onClose={vi.fn()} />);
  return { user: userEvent.setup(), dialog: screen.getByRole("dialog", { name: "New roll call" }), onConfirm };
}

test("until today's Roll calls are read, Start waits; then a title used today warns before starting", async () => {
  let answer!: (value: { rollCalls: TodayRollCall[] }) => void;
  usedTodayRollCalls.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { user, dialog, onConfirm } = setup();
  await user.click(within(dialog).getByRole("radio", { name: "Morning" }));

  const start = within(dialog).getByRole("button", { name: "Checking…" });
  expect(start.getAttribute("aria-disabled")).toBe("true");
  await user.click(start);
  expect(onConfirm).not.toHaveBeenCalled();

  answer({ rollCalls: [morningToday] });
  expect((await within(dialog).findByRole("status")).textContent).toContain("Already started today by Ayşe.");
  await user.click(within(dialog).getByRole("button", { name: "Start a new one anyway" }));
  expect(onConfirm).toHaveBeenCalledExactlyOnceWith(10);
});

test("when today's Roll calls can't be read, Start works without a warning", async () => {
  usedTodayRollCalls.mockRejectedValue(new TypeError("Failed to fetch"));
  const { user, dialog, onConfirm } = setup();
  await user.click(within(dialog).getByRole("radio", { name: "Morning" }));

  await user.click(await within(dialog).findByRole("button", { name: "Start roll call" }));

  await waitFor(() => expect(onConfirm).toHaveBeenCalledExactlyOnceWith(10));
  expect(within(dialog).queryByRole("status")).toBeNull();
});

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { localToDate } from "@/lib/time";
import { TitlePicker } from "./title-picker";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const titles = [
  { id: 10, name: "Morning", usualTime: "07:30", retiredAt: null },
  { id: 11, name: "Evening", usualTime: "19:00", retiredAt: null },
  { id: 12, name: "Old", usualTime: "07:30", retiredAt: "2026-01-01T00:00:00Z" },
];

function setup({ at = "2026-03-02T07:45", onConfirm = vi.fn<(titleId: number) => Promise<ActionState>>().mockResolvedValue(null) } = {}) {
  const onClose = vi.fn();
  render(<TitlePicker heading="New roll call" titles={titles} now={localToDate(at)} onConfirm={onConfirm} onClose={onClose} />);
  const dialog = screen.getByRole("dialog", { name: "New roll call" });
  return { user: userEvent.setup(), dialog, onConfirm, onClose };
}

const choice = (dialog: HTMLElement, name: string | RegExp) => within(dialog).getByRole("radio", { name });

test("lists the active titles, with the one whose usual time is nearest to now picked; confirming starts under it", async () => {
  const { user, dialog, onConfirm } = setup();

  const group = within(dialog).getByRole("radiogroup", { name: "Title" });
  expect(within(group).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Morning", "Evening"]);
  expect(choice(dialog, "Morning").getAttribute("aria-checked")).toBe("true");

  await user.click(within(dialog).getByRole("button", { name: "Start roll call" }));

  expect(onConfirm).toHaveBeenCalledExactlyOnceWith(10);
});

test("with no title near now nothing is picked, and confirming asks for one first", async () => {
  const { user, dialog, onConfirm } = setup({ at: "2026-03-02T13:00" });

  expect(within(dialog).getAllByRole("radio").every((r) => r.getAttribute("aria-checked") === "false")).toBe(true);
  await user.click(within(dialog).getByRole("button", { name: "Start roll call" }));

  expect(onConfirm).not.toHaveBeenCalled();
  expect(within(dialog).getByRole("alert").textContent).toBe("Pick a title.");

  await user.click(choice(dialog, "Evening"));
  expect(within(dialog).queryByRole("alert")).toBeNull();
  await user.click(within(dialog).getByRole("button", { name: "Start roll call" }));
  expect(onConfirm).toHaveBeenCalledExactlyOnceWith(11);
});

test("Cancel closes it without starting anything", async () => {
  const { user, dialog, onConfirm, onClose } = setup();

  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

  expect(onClose).toHaveBeenCalledOnce();
  expect(onConfirm).not.toHaveBeenCalled();
});

test("a start that fails says why and stays open; repeat presses while it runs start once", async () => {
  let finish!: (value: ActionState) => void;
  const onConfirm = vi.fn<(titleId: number) => Promise<ActionState>>().mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const { user, dialog } = setup({ onConfirm });
  const start = within(dialog).getByRole("button", { name: "Start roll call" });

  await user.click(start);
  await user.click(start);
  expect(onConfirm).toHaveBeenCalledOnce();

  finish({ error: { key: "errors.generic" } });
  await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toBe("Something went wrong."));
  expect(screen.getByRole("dialog", { name: "New roll call" })).toBe(dialog);
});

test("with no active titles it says so and offers nothing to start", () => {
  const onClose = vi.fn();
  render(<TitlePicker heading="New roll call" titles={[titles[2]]} onConfirm={vi.fn()} onClose={onClose} />);
  const dialog = screen.getByRole("dialog", { name: "New roll call" });

  expect(within(dialog).getByText("There are no roll call titles yet. Ask an admin to add one in Settings.")).toBeTruthy();
  expect(within(dialog).queryByRole("button", { name: "Start roll call" })).toBeNull();
});

const usedToday = [
  { titleId: 11, canOpen: true, publicId: "abc123", status: "saved", startedBy: "Ayşe", startedAt: localToDate("2026-03-02T19:05").toISOString() },
  { titleId: 11, canOpen: false, startedBy: "Fatma", startedAt: localToDate("2026-03-02T19:10").toISOString() },
  { titleId: 10, canOpen: true, publicId: "def456", status: "open", startedBy: "Ayşe", startedAt: localToDate("2026-03-02T07:31").toISOString() },
] as const;

function setupUsed(onConfirm = vi.fn<(titleId: number) => Promise<ActionState>>().mockResolvedValue(null)) {
  render(
    <TitlePicker heading="New roll call" titles={titles} usedToday={usedToday} now={localToDate("2026-03-02T13:00")} onConfirm={onConfirm} onClose={vi.fn()} />,
  );
  return { user: userEvent.setup(), dialog: screen.getByRole("dialog", { name: "New roll call" }), onConfirm };
}

test("tags the titles used today; picking one lists today's Roll calls under it, and confirming starts a new one anyway", async () => {
  const { user, dialog, onConfirm } = setupUsed();
  expect(within(dialog).getAllByRole("radio").map((r) => r.textContent)).toEqual(["MorningUsed today", "EveningUsed today"]);
  expect(within(dialog).queryByRole("link")).toBeNull();

  await user.click(choice(dialog, /Evening/));

  const warning = within(dialog).getByRole("status");
  expect(warning.textContent).toContain("Already started today by Ayşe and Fatma.");
  const open = within(warning).getByRole("link", { name: "Open it" });
  expect(open.getAttribute("href")).toBe("/attendance/abc123");
  expect(within(warning).getByText(/Ayşe, 19:05/).textContent).toContain("Saved");
  expect(within(warning).getByText("Already started by Fatma at 19:10; you can't open it.")).toBeTruthy();
  expect(within(warning).getAllByRole("link")).toHaveLength(1);

  await user.click(within(dialog).getByRole("button", { name: "Start a new one anyway" }));
  expect(onConfirm).toHaveBeenCalledExactlyOnceWith(11);
});

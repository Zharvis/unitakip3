import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { Toast, type ToastState } from "@/components/toast";

vi.mock("@/lib/i18n/client", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

afterEach(() => vi.useRealTimers());

function Harness({ first, onClose }: { first: ToastState | null; onClose?: () => void }) {
  const [toast, setToast] = useState(first);
  return (
    <>
      <button type="button" onClick={() => setToast({ id: (toast?.id ?? 0) + 1, tone: "error", text: "Next" })}>
        show next
      </button>
      <Toast
        toast={toast}
        onClose={() => {
          onClose?.();
          setToast(null);
        }}
      />
    </>
  );
}

test("shows the text in a named region, without an Undo button when there is nothing to undo", async () => {
  render(<Harness first={{ id: 1, tone: "ok", text: "Saved" }} />);

  const region = await screen.findByRole("region", { name: "admin.toast.region" });
  expect(region.textContent).toContain("Saved");
  expect(screen.getByRole("button", { name: "admin.toast.dismiss" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "admin.toast.undo" })).toBeNull();
});

test("Undo calls back, then the toast closes", async () => {
  const user = userEvent.setup();
  const onUndo = vi.fn();
  const onClose = vi.fn();
  render(<Harness first={{ id: 1, tone: "ok", text: "Removed", onUndo }} onClose={onClose} />);

  await user.click(await screen.findByRole("button", { name: "admin.toast.undo" }));

  expect(onUndo).toHaveBeenCalledOnce();
  expect(onClose).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByText("Removed")).toBeNull());
});

test.each([
  ["the close button", async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("button", { name: "admin.toast.dismiss" }))],
  ["Escape on the card", async (user: ReturnType<typeof userEvent.setup>) => {
    screen.getByRole("button", { name: "admin.toast.dismiss" }).focus();
    await user.keyboard("{Escape}");
  }],
])("%s dismisses it without undoing", async (_name, dismiss) => {
  const user = userEvent.setup();
  const onUndo = vi.fn();
  const onClose = vi.fn();
  render(<Harness first={{ id: 1, tone: "ok", text: "Removed", onUndo }} onClose={onClose} />);
  await screen.findByText("Removed");

  await dismiss(user);

  expect(onClose).toHaveBeenCalledOnce();
  expect(onUndo).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByText("Removed")).toBeNull());
});

test("a newer toast replaces the one showing and stays up", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<Harness first={{ id: 1, tone: "ok", text: "Saved" }} onClose={onClose} />);
  await screen.findByText("Saved");

  await user.click(screen.getByRole("button", { name: "show next" }));

  await screen.findByText("Next");
  await waitFor(() => expect(screen.queryByText("Saved")).toBeNull());
  expect(onClose).not.toHaveBeenCalled();
});

test("leaves on its own after 8 seconds", async () => {
  vi.useFakeTimers();
  const onClose = vi.fn();
  render(<Harness first={{ id: 1, tone: "ok", text: "Saved" }} onClose={onClose} />);

  await act(() => vi.advanceTimersByTimeAsync(7900));
  expect(onClose).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(200));
  expect(onClose).toHaveBeenCalledOnce();
});

test("screen readers hear the message, and that it has an action", async () => {
  render(<Harness first={{ id: 1, tone: "ok", text: "Removed", onUndo: () => {} }} />);

  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Removed"));
  expect(screen.getByRole("status").textContent).toContain("admin.toast.actions");
});

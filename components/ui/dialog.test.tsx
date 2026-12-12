import { render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { Dialog, DialogCloseIcon, DialogContent, DialogRoot, DialogTitle } from "@/components/ui/dialog";

vi.mock("@/lib/i18n/client", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

function Page({ autofocus = false }: { autofocus?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Rename</Button>
      {open && (
        <Dialog title="Rename group" onClose={() => setOpen(false)}>
          <Button>First</Button>
          <Button data-autofocus={autofocus ? "" : undefined}>Second</Button>
        </Dialog>
      )}
    </>
  );
}

test.each<[string, (user: UserEvent) => Promise<void>]>([
  ["Escape", (user) => user.keyboard("{Escape}")],
  ["the close button", (user) => user.click(screen.getByRole("button", { name: "common.close" }))],
])("a dialog is named by its title, and %s closes it with focus back on its opener", async (_, close) => {
  const user = userEvent.setup();
  render(<Page />);
  const opener = screen.getByRole("button", { name: "Rename" });

  await user.click(opener);
  const dialog = await screen.findByRole("dialog", { name: "Rename group" });
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

  await close(user);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(opener);
});

test("focus starts on the control marked data-autofocus", async () => {
  const user = userEvent.setup();
  render(<Page autofocus />);
  await user.click(screen.getByRole("button", { name: "Rename" }));
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Second" })));
});

test("a dialog built from the parts keeps the caller's ref, focus rule and close button", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  const ref = { current: null as HTMLDivElement | null };
  render(
    <DialogRoot open onOpenChange={(open) => !open && onClose()}>
      <DialogContent ref={ref} variant="sheet" className="sm:max-w-md">
        <DialogTitle>Entry</DialogTitle>
        <DialogCloseIcon />
        <Button data-autofocus>Save</Button>
      </DialogContent>
    </DialogRoot>,
  );
  const dialog = await screen.findByRole("dialog", { name: "Entry" });
  expect(ref.current).toBe(dialog);
  expect(dialog.className).toContain("sm:max-w-md");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Save" })));

  await user.click(screen.getByRole("button", { name: "common.close" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

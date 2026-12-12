import { render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

vi.mock("@/lib/i18n/client", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

function Page({ onConfirm, label }: { onConfirm: () => void; label?: string }) {
  const [asking, setAsking] = useState(false);
  return (
    <form>
      <Button onClick={() => setAsking(true)}>Delete</Button>
      {asking && (
        <ConfirmDialog
          title="Delete Winter?"
          description="Its entries go with it."
          confirmLabel={label}
          variant="danger"
          onConfirm={onConfirm}
          onClose={() => setAsking(false)}
        />
      )}
    </form>
  );
}

test.each<[string, string | undefined, (user: UserEvent) => Promise<void>, number]>([
  ["Cancel", undefined, (user) => user.click(screen.getByRole("button", { name: "common.cancel" })), 0],
  ["Escape", undefined, (user) => user.keyboard("{Escape}"), 0],
  ["Enter on the focused Cancel", undefined, (user) => user.keyboard("{Enter}"), 0],
  ["the default confirming button", undefined, (user) => user.click(screen.getByRole("button", { name: "common.confirm" })), 1],
  ["a named confirming button", "Delete it", (user) => user.click(screen.getByRole("button", { name: "Delete it" })), 1],
])("ConfirmDialog answered with %s", async (_, label, answer, confirmed) => {
  const user = userEvent.setup();
  const onConfirm = vi.fn();
  render(<Page onConfirm={onConfirm} label={label} />);
  const opener = screen.getByRole("button", { name: "Delete" });

  await user.click(opener);
  const dialog = await screen.findByRole("alertdialog", { name: "Delete Winter?" });
  expect(dialog.getAttribute("aria-describedby")).toBe(screen.getByText("Its entries go with it.").id);
  // Outside the form it was asked from: its buttons belong to no form.
  expect(dialog.closest("form")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "common.cancel" })));

  await answer(user);
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(onConfirm).toHaveBeenCalledTimes(confirmed);
  expect(document.activeElement).toBe(opener);
});

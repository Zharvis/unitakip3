import { render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { DialogButton, DialogForm } from "@/components/dialog-button";
import { Input } from "@/components/ui/input";

vi.mock("@/lib/i18n/client", () => {
  const t = Object.assign((key: string) => key, {
    message: (m: { key: string } | { text: string }) => ("key" in m ? m.key : m.text),
  });
  return { useI18n: () => ({ t }) };
});

function setup(result: ActionState, onOpen?: () => void) {
  const sent: Record<string, FormDataEntryValue>[] = [];
  const action = vi.fn(async (_: ActionState, form: FormData) => {
    sent.push(Object.fromEntries(form));
    return result;
  });
  render(
    <DialogButton label="New group" title="Add a group" variant="secondary" onOpen={onOpen}>
      <DialogForm action={action} submit="Add">
        <Input name="name" aria-label="Name" data-autofocus />
      </DialogForm>
    </DialogButton>,
  );
  return { action, sent, user: userEvent.setup(), opener: screen.getByRole("button", { name: "New group" }) };
}

test.each<[string, (user: UserEvent) => Promise<void>]>([
  ["Cancel", (user) => user.click(screen.getByRole("button", { name: "common.cancel" }))],
  ["Escape", (user) => user.keyboard("{Escape}")],
  ["the close button", (user) => user.click(screen.getByRole("button", { name: "common.close" }))],
])("%s discards the dialog's form: nothing is sent, and the next opening starts empty", async (_, dismiss) => {
  const onOpen = vi.fn();
  const { action, user, opener } = setup({ ok: true }, onOpen);

  await user.click(opener);
  await screen.findByRole("dialog", { name: "Add a group" });
  expect(onOpen).toHaveBeenCalledTimes(1);
  const name = screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });
  await waitFor(() => expect(document.activeElement).toBe(name));
  await user.keyboard("Year 5");

  await dismiss(user);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(action).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(opener);

  await user.click(opener);
  await screen.findByRole("dialog", { name: "Add a group" });
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe("");
});

test("a successful submit closes the dialog and shows its notice next to the button", async () => {
  const { sent, user, opener } = setup({ ok: true, notice: { text: "Group added." } });

  await user.click(opener);
  await screen.findByRole("dialog", { name: "Add a group" });
  await user.type(screen.getByRole("textbox", { name: "Name" }), "Year 5");
  await user.click(screen.getByRole("button", { name: "Add" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sent).toEqual([{ name: "Year 5" }]);
  expect(screen.getByRole("status").textContent).toBe("Group added.");
  expect(document.activeElement).toBe(opener);

  // Opening again clears the notice.
  await user.click(opener);
  await screen.findByRole("dialog", { name: "Add a group" });
  expect(screen.getByRole("status", { hidden: true }).textContent).toBe("");
});

test("a failed submit keeps the dialog open with the error and what was typed", async () => {
  const { user, opener } = setup({ error: { text: "That name is taken." } });

  await user.click(opener);
  await screen.findByRole("dialog", { name: "Add a group" });
  await user.type(screen.getByRole("textbox", { name: "Name" }), "Year 5");
  await user.click(screen.getByRole("button", { name: "Add" }));

  expect((await screen.findByRole("alert")).textContent).toBe("That name is taken.");
  expect(screen.getByRole("dialog", { name: "Add a group" })).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe("Year 5");
});

test("a disabled DialogButton doesn't open", async () => {
  const user = userEvent.setup();
  render(
    <DialogButton label="New group" title="Add a group" disabled>
      content
    </DialogButton>,
  );
  await user.click(screen.getByRole("button", { name: "New group" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

import { render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";

vi.mock("@/lib/i18n/client", () => {
  const t = Object.assign((key: string) => key, {
    message: (m: { key: string } | { text: string }) => ("key" in m ? m.key : m.text),
  });
  return { useI18n: () => ({ t }) };
});

/** An action that records what was submitted and answers with `result`. */
function recorder(result: ActionState = { ok: true }) {
  const sent: Record<string, FormDataEntryValue>[] = [];
  const action = vi.fn(async (_: ActionState, form: FormData) => {
    sent.push(Object.fromEntries(form));
    return result;
  });
  return { action, sent };
}

test.each<[string, (user: UserEvent) => Promise<void>]>([
  ["Cancel", (user) => user.click(screen.getByRole("button", { name: "common.cancel" }))],
  ["Escape", (user) => user.keyboard("{Escape}")],
])("a form with `confirm` asks first, and %s doesn't submit it", async (_, refuse) => {
  const user = userEvent.setup();
  const { action } = recorder();
  render(
    <ActionForm action={action} confirm="Delete Winter?">
      <input type="hidden" name="id" value="7" />
      <SubmitButton variant="danger">Delete</SubmitButton>
    </ActionForm>,
  );
  const submit = screen.getByRole("button", { name: "Delete" });

  await user.click(submit);
  await screen.findByRole("alertdialog", { name: "Delete Winter?" });
  expect(action).not.toHaveBeenCalled();

  await refuse(user);
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(action).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(submit);
});

test.each<[string, string | undefined, string]>([
  ["the default button", undefined, "common.confirm"],
  ["its `confirmLabel`", "Delete it", "Delete it"],
])("confirming with %s submits the form once, with the button that sent it", async (_, confirmLabel, name) => {
  const user = userEvent.setup();
  const { action, sent } = recorder();
  render(
    <ActionForm action={action} confirm="Decide?" confirmLabel={confirmLabel}>
      <input type="hidden" name="id" value="7" />
      <SubmitButton name="decision" value="accept">
        Accept
      </SubmitButton>
      <SubmitButton name="decision" value="reject" variant="danger">
        Reject
      </SubmitButton>
    </ActionForm>,
  );

  await user.click(screen.getByRole("button", { name: "Reject" }));
  await user.click(await screen.findByRole("button", { name }));

  await waitFor(() => expect(sent).toEqual([{ id: "7", decision: "reject" }]));
  expect(screen.queryByRole("alertdialog")).toBeNull();

  // The answer is asked again for the next submit.
  await user.click(screen.getByRole("button", { name: "Accept" }));
  await screen.findByRole("alertdialog", { name: "Decide?" });
  expect(action).toHaveBeenCalledTimes(1);
});

test("without `confirm` the form submits at once and shows the action's notice", async () => {
  const user = userEvent.setup();
  const { action, sent } = recorder({ ok: true, notice: { text: "Saved." } });
  render(
    <ActionForm action={action}>
      <Input name="name" aria-label="Name" defaultValue="Ada" />
      <SubmitButton title="Save" disabled={false}>
        <svg aria-hidden />
      </SubmitButton>
    </ActionForm>,
  );

  await user.click(screen.getByRole("button", { name: "Save" }));

  expect((await screen.findByRole("status")).textContent).toBe("Saved.");
  expect(sent).toEqual([{ name: "Ada" }]);
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("SubmitButton is disabled on request", () => {
  render(
    <ActionForm action={async () => null}>
      <SubmitButton disabled>Save</SubmitButton>
    </ActionForm>,
  );
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
});

test.each<[string, string, string]>([
  ["a text input", "errors.nameRequired", "textbox"],
  ["a Select, on its trigger", "errors.kindRequired", "combobox"],
])("a server error about one field marks %s, describes it and focuses it", async (_, key, role) => {
  const user = userEvent.setup();
  const { action } = recorder({ error: { key } as NonNullable<ActionState>["error"] });
  render(
    <ActionForm action={action} fields={{ ["errors.kindRequired" as "errors.nameRequired"]: "kind" }}>
      <Field>
        <FieldLabel>Name</FieldLabel>
        <Input name="name" defaultValue="Ada" />
      </Field>
      <Field>
        <FieldLabel>Kind</FieldLabel>
        <Select name="kind" defaultValue="a">
          <SelectTrigger />
          <SelectContent>
            <SelectItem value="a">Group</SelectItem>
            <SelectItem value="b">Club</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <SubmitButton>Save</SubmitButton>
    </ActionForm>,
  );
  const fields = { textbox: screen.getByRole("textbox", { name: "Name" }), combobox: screen.getByRole("combobox", { name: "Kind" }) };
  const field = fields[role as keyof typeof fields];
  const other = role === "textbox" ? fields.combobox : fields.textbox;

  await user.click(screen.getByRole("button", { name: "Save" }));

  const error = await screen.findByRole("alert");
  expect(error.textContent).toBe(key);
  await waitFor(() => expect(field.getAttribute("aria-invalid")).toBe("true"));
  expect(field.getAttribute("aria-describedby")).toContain(error.id);
  expect(document.activeElement).toBe(field);
  expect(other.hasAttribute("aria-invalid")).toBe(false);
  // A failed submit keeps what was entered.
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe("Ada");
});

test("typing in the marked field clears the mark", async () => {
  const user = userEvent.setup();
  const { action } = recorder({ error: { key: "errors.nameRequired" } });
  render(
    <ActionForm action={action}>
      <Input name="name" aria-label="Name" />
      <SubmitButton>Save</SubmitButton>
    </ActionForm>,
  );
  const name = screen.getByRole("textbox", { name: "Name" });

  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(name.getAttribute("aria-invalid")).toBe("true"));

  await user.type(name, "A");
  expect(name.hasAttribute("aria-invalid")).toBe(false);
  expect(name.hasAttribute("aria-describedby")).toBe(false);
});

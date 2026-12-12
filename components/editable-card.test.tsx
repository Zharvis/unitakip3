import { render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { EditableCard } from "@/components/editable-card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";

vi.mock("@/lib/i18n/client", () => {
  const t = Object.assign((key: string) => key, {
    message: (m: { key: string } | { text: string }) => ("key" in m ? m.key : m.text),
  });
  return { useI18n: () => ({ t }) };
});

const kind = (
  <Select name="kind" defaultValue="a">
    <SelectTrigger aria-label="Kind" />
    <SelectContent>
      <SelectItem value="a">Group</SelectItem>
      <SelectItem value="b">Club</SelectItem>
    </SelectContent>
  </Select>
);
const name = <Input name="name" aria-label="Name" defaultValue="Ada" />;

function setup(fields: React.ReactNode, result: ActionState = { ok: true }) {
  const sent: Record<string, FormDataEntryValue>[] = [];
  const action = async (_: ActionState, form: FormData) => {
    sent.push(Object.fromEntries(form));
    return result;
  };
  render(
    <EditableCard title="Details" view={<p>Ada, Group</p>} action={action} extra={<p>Danger zone</p>}>
      <input type="hidden" name="id" value="7" />
      {fields}
    </EditableCard>,
  );
  return { sent, user: userEvent.setup() };
}

test.each<[string, React.ReactNode, string, string]>([
  ["a text field", <>{name}{kind}</>, "textbox", "Name"],
  ["a Select, by its trigger", <>{kind}{name}</>, "combobox", "Kind"],
])("Edit turns the card into its form with focus on the first field: %s", async (_, fields, role, label) => {
  const { user } = setup(fields);
  expect(screen.getByText("Ada, Group")).toBeTruthy();
  expect(screen.queryByText("Danger zone")).toBeNull();

  await user.click(screen.getByRole("button", { name: "common.edit" }));

  expect(screen.queryByText("Ada, Group")).toBeNull();
  expect(screen.getByText("Danger zone")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "common.edit" })).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole(role, { name: label })));
});

test.each<[string, (user: UserEvent) => Promise<void>, number]>([
  ["Cancel", (user) => user.click(screen.getByRole("button", { name: "common.cancel" })), 0],
  ["Escape", (user) => user.keyboard("{Escape}"), 0],
  ["a successful save", (user) => user.click(screen.getByRole("button", { name: "common.save" })), 1],
])("%s returns to the read-only view with focus on Edit", async (_, leave, submits) => {
  const { sent, user } = setup(<>{name}{kind}</>);
  await user.click(screen.getByRole("button", { name: "common.edit" }));
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Name" })));

  await leave(user);

  const edit = await screen.findByRole("button", { name: "common.edit" });
  expect(screen.getByText("Ada, Group")).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(edit));
  expect(sent).toEqual(submits ? [{ id: "7", name: "Ada", kind: "a" }] : []);
});

test("Escape in an open Select closes its list, not the form", async () => {
  const { user } = setup(<>{name}{kind}</>);
  await user.click(screen.getByRole("button", { name: "common.edit" }));
  await user.click(screen.getByRole("combobox", { name: "Kind" }));
  await screen.findByRole("option", { name: "Club" });

  await user.keyboard("{Escape}");

  await waitFor(() => expect(screen.queryByRole("option", { name: "Club" })).toBeNull());
  expect(screen.getByRole("combobox", { name: "Kind" })).toBeTruthy();
});

test("Escape closes an open Select's list, not the form, before focus has moved into the list", async () => {
  const { user } = setup(<>{name}{kind}</>);
  await user.click(screen.getByRole("button", { name: "common.edit" }));
  const trigger = screen.getByRole("combobox", { name: "Kind" });
  await user.click(trigger);
  await screen.findByRole("option", { name: "Club" });
  trigger.focus();

  await user.keyboard("{Escape}");

  await waitFor(() => expect(screen.queryByRole("option", { name: "Club" })).toBeNull());
  expect(screen.getByRole("combobox", { name: "Kind" })).toBeTruthy();
});

test("without canEdit it is a plain read-only card", () => {
  render(
    <EditableCard title="Details" view={<p>Ada</p>} action={async () => null} canEdit={false}>
      {name}
    </EditableCard>,
  );
  expect(screen.getByText("Ada")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

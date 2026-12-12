import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { AddRow, EditorForm, SettingsEditorScope, SettingsRow } from "@/components/settings-editor";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";

vi.mock("@/lib/i18n/client", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/action-form", () => ({
  ActionForm: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <form className={className}>{children}</form>
  ),
  SubmitButton: ({ children }: { children: React.ReactNode }) => <button type="submit">{children}</button>,
}));

function Page() {
  return (
    <SettingsEditorScope>
      <SettingsRow
        id="winter"
        editLabel="Edit Winter"
        editor={
          <EditorForm action={async () => null}>
            <Input aria-label="Name" defaultValue="Winter" />
            <Select defaultValue="a" items={["a", "b"]}>
              <SelectTrigger aria-label="Kind" />
              <SelectContent>
                <SelectItem value="a">a</SelectItem>
                <SelectItem value="b">b</SelectItem>
              </SelectContent>
            </Select>
          </EditorForm>
        }
      >
        Winter
      </SettingsRow>
      <AddRow id="new" label="Add term" editor={<EditorForm action={async () => null}>new</EditorForm>} />
    </SettingsEditorScope>
  );
}

test("Edit opens the row's editor with focus on its first field, and pressing it again closes it", async () => {
  const user = userEvent.setup();
  render(<Page />);
  const edit = screen.getByRole("button", { name: "Edit Winter" });
  expect(edit.getAttribute("aria-expanded")).toBe("false");

  await user.click(edit);

  expect(edit.getAttribute("aria-expanded")).toBe("true");
  const name = screen.getByRole("textbox", { name: "Name" });
  expect(document.activeElement).toBe(name);
  expect(document.getElementById(edit.getAttribute("aria-controls")!)?.contains(name)).toBe(true);

  await user.click(edit);
  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
  expect(edit.getAttribute("aria-expanded")).toBe("false");
});

test.each([
  ["Cancel", (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("button", { name: "common.cancel" }))],
  ["Escape", (user: ReturnType<typeof userEvent.setup>) => user.keyboard("{Escape}")],
])("%s closes the editor and returns focus to its Edit button", async (_name, close) => {
  const user = userEvent.setup();
  render(<Page />);
  const edit = screen.getByRole("button", { name: "Edit Winter" });
  await user.click(edit);

  await close(user);

  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(edit));
});

test("Escape in an open select closes only its list; the editor stays", async () => {
  const user = userEvent.setup();
  render(<Page />);
  await user.click(screen.getByRole("button", { name: "Edit Winter" }));
  await user.click(screen.getByRole("combobox", { name: "Kind" }));
  await screen.findByRole("listbox");

  await user.keyboard("{Escape}");

  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  expect(screen.getByRole("textbox", { name: "Name" })).toBeTruthy();
});

test("Escape closes an open select's list, not the editor, before focus has moved into the list", async () => {
  const user = userEvent.setup();
  render(<Page />);
  await user.click(screen.getByRole("button", { name: "Edit Winter" }));
  const trigger = screen.getByRole("combobox", { name: "Kind" });
  await user.click(trigger);
  await screen.findByRole("listbox");
  trigger.focus();

  await user.keyboard("{Escape}");

  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  expect(screen.getByRole("textbox", { name: "Name" })).toBeTruthy();
});

test("opening another editor closes the one that was open", async () => {
  const user = userEvent.setup();
  render(<Page />);
  await user.click(screen.getByRole("button", { name: "Edit Winter" }));

  await user.click(screen.getByRole("button", { name: "Add term" }));

  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
  expect(screen.getByRole("button", { name: "Add term" }).getAttribute("aria-expanded")).toBe("true");
});

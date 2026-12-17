import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { UsersConsole, type AdminUser } from "./users-console";

const actions = vi.hoisted(() => ({
  setRoles: vi.fn(async (changes: { id: string }[]) => ({ done: changes.map((c) => c.id) })),
  removePendingUserFromFacility: vi.fn(async () => ({})),
  setRollCallTaker: vi.fn(async () => ({})),
}));
vi.mock("./actions", () => actions);
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const user = (over: Partial<AdminUser> & Pick<AdminUser, "id" | "name" | "role">): AdminUser => ({
  email: null,
  studentId: null,
  student: null,
  match: null,
  rollCallTaker: false,
  signedUp: "01.09.2026",
  ...over,
});

const ADA = user({ id: "u-ada", name: "Ada", role: "staff" });
const BORA = user({ id: "u-bora", name: "Bora", role: "facility_admin" });
const CEM = user({ id: "u-cem", name: "Cem", role: "student", studentId: 7, student: { name: "Cem", active: true } });
const DENIZ = user({ id: "u-deniz", name: "Deniz", role: "pending" });
const EFE = user({ id: "u-efe", name: "Efe", role: "pending" });
const UNLINKED = [
  { id: 11, name: "Lale Kaya" },
  { id: 12, name: "Mert Demir" },
];

function setup() {
  render(<UsersConsole pending={[DENIZ, EFE]} users={[ADA, BORA, CEM]} selfId="u-self" unlinked={UNLINKED} />);
  return userEvent.setup();
}

const openEditor = async (ui: UserEvent, name: string) => {
  await ui.click(screen.getByRole("button", { name: `Change role for ${name}` }));
  return screen.findByRole("radiogroup", { name: `Role for ${name}` });
};
const save = (ui: UserEvent) => ui.click(screen.getByRole("button", { name: "Save" }));

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockClear();
});

test("the role editor opens on the saved role, with focus on it, and Save waits for a change", async () => {
  const ui = setup();

  const roles = await openEditor(ui, "Ada");

  const staff = within(roles).getByRole("radio", { name: /^Staff/ });
  expect(staff.getAttribute("aria-checked")).toBe("true");
  await waitFor(() => expect(document.activeElement).toBe(staff));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
});

test.each([
  { name: "Ada", pick: /^Facility admin/, question: /^Make Ada a facility admin\?/, role: "facility_admin" },
  { name: "Bora", pick: /^Staff/, question: /^Remove facility admin rights from Bora\?/, role: "staff" },
])("giving or taking facility admin rights asks first: $name to $role", async ({ name, pick, question, role }) => {
  const ui = setup();
  const roles = await openEditor(ui, name);
  await ui.click(within(roles).getByRole("radio", { name: pick }));

  await save(ui);
  const asked = await screen.findByRole("alertdialog", { name: question });
  await ui.click(within(asked).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(actions.setRoles).not.toHaveBeenCalled();
  expect(screen.getByRole("radiogroup", { name: `Role for ${name}` })).toBeTruthy();

  await save(ui);
  await ui.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirm" }));
  await waitFor(() =>
    expect(actions.setRoles).toHaveBeenCalledExactlyOnceWith([{ id: `u-${name.toLowerCase()}`, role, studentId: null }]),
  );
  await waitFor(() => expect(screen.queryByRole("radiogroup")).toBeNull());
});

test("a student needs a linked Student, picked from the free ones, and saves without a question", async () => {
  const ui = setup();
  const roles = await openEditor(ui, "Ada");

  await ui.click(within(roles).getByRole("radio", { name: /^Student/ }));
  const picker = screen.getByRole("combobox", { name: "Linked student" });
  expect(picker.textContent).toBe("Choose a student…");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);

  await ui.click(picker);
  await ui.click(await screen.findByRole("option", { name: "Mert Demir" }));
  await save(ui);

  await waitFor(() =>
    expect(actions.setRoles).toHaveBeenCalledExactlyOnceWith([{ id: "u-ada", role: "student", studentId: 12 }]),
  );
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("Remove access asks first; Escape on the question keeps the editor open", async () => {
  const ui = setup();
  await openEditor(ui, "Ada");

  await ui.click(screen.getByRole("button", { name: "Remove access" }));
  await screen.findByRole("alertdialog", { name: /^Remove Ada's access\?/ });
  await ui.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(actions.setRoles).not.toHaveBeenCalled();
  expect(screen.getByRole("radiogroup", { name: "Role for Ada" })).toBeTruthy();

  await ui.click(screen.getByRole("button", { name: "Remove access" }));
  await ui.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove access" }));
  await waitFor(() =>
    expect(actions.setRoles).toHaveBeenCalledExactlyOnceWith([{ id: "u-ada", role: "pending", studentId: null }]),
  );
});

test("Escape in the editor closes it and hands focus back to its button", async () => {
  const ui = setup();
  await openEditor(ui, "Ada");

  await ui.keyboard("{Escape}");

  await waitFor(() => expect(screen.queryByRole("radiogroup")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change role for Ada" })));
});

test("Escape on the open Student list closes the list, not the editor", async () => {
  const ui = setup();
  const roles = await openEditor(ui, "Ada");
  await ui.click(within(roles).getByRole("radio", { name: /^Student/ }));
  await ui.click(screen.getByRole("combobox", { name: "Linked student" }));
  await screen.findByRole("option", { name: "Lale Kaya" });

  await ui.keyboard("{Escape}");

  await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
  expect(screen.getByRole("radiogroup", { name: "Role for Ada" })).toBeTruthy();
});

test("Escape closes the Student list, not the editor, before focus has moved into the list", async () => {
  const ui = setup();
  const roles = await openEditor(ui, "Ada");
  await ui.click(within(roles).getByRole("radio", { name: /^Student/ }));
  const trigger = screen.getByRole("combobox", { name: "Linked student" });
  await ui.click(trigger);
  await screen.findByRole("option", { name: "Lale Kaya" });
  trigger.focus();

  await ui.keyboard("{Escape}");

  await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
  expect(screen.getByRole("radiogroup", { name: "Role for Ada" })).toBeTruthy();
});

test("removing a waiting account from the facility asks first, then removes it and moves focus to the next row", async () => {
  const ui = setup();

  await ui.click(screen.getByRole("button", { name: "Remove Deniz from facility" }));
  const asked = await screen.findByRole("alertdialog", { name: /^Remove Deniz from this facility\?/ });
  await ui.click(within(asked).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(actions.removePendingUserFromFacility).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove Deniz from facility" }));

  await ui.click(screen.getByRole("button", { name: "Remove Deniz from facility" }));
  await ui.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove from facility" }));
  await waitFor(() => expect(actions.removePendingUserFromFacility).toHaveBeenCalledExactlyOnceWith("u-deniz"));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Remove Deniz from facility" })).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Approve Efe as staff" })));
});

test("the Roll call taker switch grants the grant on an active Student account", async () => {
  const ui = setup();
  const taker = screen.getByRole("switch", { name: "Roll call taker: Cem" });
  expect(taker.getAttribute("aria-checked")).toBe("false");

  await ui.click(taker);

  await waitFor(() => expect(actions.setRollCallTaker).toHaveBeenCalledExactlyOnceWith("u-cem", true));
});

test("the select-all box is mixed while only some waiting accounts are picked", async () => {
  const ui = setup();
  const all = screen.getByRole("checkbox", { name: "Select everyone awaiting approval" });

  await ui.click(screen.getByRole("checkbox", { name: "Select Deniz" }));
  expect(all.getAttribute("aria-checked")).toBe("mixed");

  await ui.click(all);
  expect(all.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("checkbox", { name: "Select Efe" }).getAttribute("aria-checked")).toBe("true");

  await ui.click(all);
  expect(all.getAttribute("aria-checked")).toBe("false");
});

test("displays a Facility admin user as Facility admin and opens their role editor on Facility admin", async () => {
  const facilityAdmin = user({ id: "u-fadmin", name: "Admin", role: "facility_admin" });
  render(<UsersConsole pending={[]} users={[facilityAdmin]} selfId="u-self" unlinked={[]} />);
  const ui = userEvent.setup();

  expect(screen.getByText("Facility admin")).toBeTruthy();
  const roles = await openEditor(ui, "Admin");
  expect(within(roles).getByRole("radio", { name: /^Facility admin/ }).getAttribute("aria-checked")).toBe("true");
  expect(within(roles).queryByRole("radio", { name: /^Admin/ })).toBeNull();
  expect(within(roles).queryByRole("radio", { name: /^System admin/ })).toBeNull();
});

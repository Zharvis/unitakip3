import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Message } from "@/lib/i18n/core";
import { UsersConsole, type AdminUser } from "./users-console";

const actions = vi.hoisted(() => ({
  setRoles: vi.fn(async (changes: { id: string }[]): Promise<{ done: string[]; error?: Message }> => ({ done: changes.map((c) => c.id) })),
  removePendingUserFromFacility: vi.fn(async () => ({})),
  setRollCallTaker: vi.fn(async () => ({})),
  setGuestName: vi.fn(async (): Promise<{ error?: Message }> => ({})),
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
  moduleAccess: [],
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

/** Made-up Modules: none of the real ones supports Guests. */
const MODULES = [
  { id: "pool", name: "Pool" },
  { id: "garden", name: "Garden" },
];
const GÜL = user({ id: "u-gul", name: "Gül Ak", email: "gul@example.test", role: "guest", moduleAccess: ["garden"] });

function setup({ users = [ADA, BORA, CEM], guestModules = [] }: Partial<React.ComponentProps<typeof UsersConsole>> = {}) {
  render(
    <UsersConsole pending={[DENIZ, EFE]} users={users} selfId="u-self" unlinked={UNLINKED} guestModules={guestModules} />,
  );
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
  render(<UsersConsole pending={[]} users={[facilityAdmin]} selfId="u-self" unlinked={[]} guestModules={[]} />);
  const ui = userEvent.setup();

  expect(screen.getByText("Facility admin")).toBeTruthy();
  const roles = await openEditor(ui, "Admin");
  expect(within(roles).getByRole("radio", { name: /^Facility admin/ }).getAttribute("aria-checked")).toBe("true");
  expect(within(roles).queryByRole("radio", { name: /^Admin/ })).toBeNull();
  expect(within(roles).queryByRole("radio", { name: /^System admin/ })).toBeNull();
});

describe("Guests", () => {
  const guestSetup = (users = [ADA, GÜL]) => setup({ users, guestModules: MODULES });
  const tick = (ui: UserEvent, name: string) => ui.click(screen.getByRole("checkbox", { name }));
  const undo = async (ui: UserEvent) => {
    await ui.click(await screen.findByRole("button", { name: "Undo" }));
    await screen.findByText("Undone");
  };

  test("are not offered while no Module supports them", async () => {
    const ui = setup();

    expect(screen.queryByRole("button", { name: /guest/i })).toBeNull();
    const roles = await openEditor(ui, "Ada");
    expect(within(roles).getAllByRole("radio")).toHaveLength(3);
    expect(within(roles).queryByRole("radio", { name: /^Guest/ })).toBeNull();
  });

  test("are approved with the Modules ticked, at least one, and Undo puts them back on the waiting list", async () => {
    const ui = guestSetup();

    await ui.click(screen.getByRole("button", { name: "Approve Deniz as a guest…" }));
    const roles = await screen.findByRole("radiogroup", { name: "Role for Deniz" });
    expect(within(roles).getByRole("radio", { name: /^Guest/ }).getAttribute("aria-checked")).toBe("true");
    const areas = screen.getByRole("group", { name: "Areas this guest may use" });
    expect(within(areas).getAllByRole("checkbox").map((c) => c.getAttribute("aria-checked"))).toEqual(["false", "false"]);

    await save(ui);
    expect(await screen.findByText("Pick at least one area this guest may use.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("checkbox", { name: "Pool" }));
    expect(actions.setRoles).not.toHaveBeenCalled();

    await tick(ui, "Pool");
    expect(screen.queryByText("Pick at least one area this guest may use.")).toBeNull();
    await save(ui);
    await screen.findByText("Deniz approved as a guest");
    expect(actions.setRoles).toHaveBeenCalledExactlyOnceWith([
      { id: "u-deniz", role: "guest", studentId: null, modules: ["pool"] },
    ]);

    await undo(ui);
    expect(actions.setRoles).toHaveBeenLastCalledWith([{ id: "u-deniz", role: "pending", studentId: null }]);
  });

  test("show their Modules in their row, or that they have none", () => {
    const idle = user({ id: "u-idil", name: "İdil", role: "guest" });
    guestSetup([user({ ...GÜL, moduleAccess: ["garden", "pool"] }), idle]);

    const [gül, idil] = screen.getAllByRole("listitem").filter((row) => within(row).queryByText("Guest"));
    // In the order the Modules come in, not that of the access.
    expect(within(gül).getByText("Pool and Garden")).toBeTruthy();
    expect(within(idil).getByText("No access to any area")).toBeTruthy();
  });

  test("can have their Modules changed, down to none, and Undo sends back exactly the ones they had", async () => {
    const ui = guestSetup();
    await openEditor(ui, "Gül Ak");
    expect(screen.getByRole("checkbox", { name: "Garden" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);

    await tick(ui, "Garden");
    await save(ui);
    await screen.findByText("Changes to Gül Ak saved");
    expect(actions.setRoles).toHaveBeenCalledExactlyOnceWith([
      { id: "u-gul", role: "guest", studentId: null, modules: [] },
    ]);
    expect(actions.setGuestName).not.toHaveBeenCalled();

    await undo(ui);
    expect(actions.setRoles).toHaveBeenLastCalledWith([
      { id: "u-gul", role: "guest", studentId: null, modules: ["garden"], restore: true },
    ]);
  });

  test("can have their name corrected, but not emptied, with Undo", async () => {
    const ui = guestSetup();
    await openEditor(ui, "Gül Ak");
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });
    expect(name.value).toBe("Gül Ak");

    await ui.clear(name);
    await ui.type(name, "  ");
    await save(ui);
    expect(await screen.findByText("Enter a name.")).toBeTruthy();
    expect(document.activeElement).toBe(name);
    expect(actions.setGuestName).not.toHaveBeenCalled();

    await ui.type(name, "Gül Akın ");
    await save(ui);
    await screen.findByText("Changes to Gül Akın saved");
    expect(actions.setGuestName).toHaveBeenCalledExactlyOnceWith("u-gul", "Gül Akın");
    expect(actions.setRoles).not.toHaveBeenCalled();

    await undo(ui);
    expect(actions.setGuestName).toHaveBeenLastCalledWith("u-gul", "Gül Ak");
    expect(actions.setRoles).not.toHaveBeenCalled();
  });

  test("keep a corrected name's Undo when saving their Modules fails", async () => {
    const ui = guestSetup();
    await openEditor(ui, "Gül Ak");
    await ui.type(screen.getByRole("textbox", { name: "Name" }), "ın");
    await tick(ui, "Pool");
    actions.setRoles.mockResolvedValueOnce({ done: [], error: { key: "errors.unsaved" } });
    await save(ui);

    await waitFor(() => expect(actions.setGuestName).toHaveBeenCalledExactlyOnceWith("u-gul", "Gül Akın"));
    await undo(ui);
    expect(actions.setGuestName).toHaveBeenLastCalledWith("u-gul", "Gül Ak");
    expect(actions.setRoles).toHaveBeenCalledOnce();
  });

  test.each([
    { change: "becoming Staff", modules: ["garden"], role: "staff" },
    { change: "losing their access", modules: ["garden", "pool"], role: "pending" },
    { change: "losing their access without having a Module", modules: [], role: "pending" },
  ])("get their role and exact Modules back with Undo after $change", async ({ modules, role }) => {
    const ui = guestSetup([ADA, user({ ...GÜL, moduleAccess: modules })]);
    const roles = await openEditor(ui, "Gül Ak");
    if (role === "staff") {
      await ui.click(within(roles).getByRole("radio", { name: /^Staff/ }));
      expect(screen.queryByRole("checkbox", { name: "Pool" })).toBeNull();
      await save(ui);
    } else {
      await ui.click(screen.getByRole("button", { name: "Remove access" }));
      await ui.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove access" }));
    }
    await waitFor(() => expect(actions.setRoles).toHaveBeenCalledExactlyOnceWith([{ id: "u-gul", role, studentId: null }]));

    await undo(ui);
    expect(actions.setRoles).toHaveBeenLastCalledWith([
      { id: "u-gul", role: "guest", studentId: null, modules, restore: true },
    ]);
  });

  test("are left out of bulk approval", async () => {
    const ui = guestSetup();
    await ui.click(screen.getByRole("checkbox", { name: "Select everyone awaiting approval" }));

    const bulk = screen.getByText("2 selected").parentElement!;
    expect(within(bulk).getAllByRole("button").map((b) => b.textContent)).toEqual(["Approve as staff", "Clear selection"]);
  });

  test.each(["gul ak", "gul@example"])("are found by name and email: %s", async (query) => {
    const many = Array.from({ length: 9 }, (_, i) => user({ id: `u-${i}`, name: `Staff ${i}`, role: "staff" }));
    const ui = guestSetup([...many, GÜL]);

    await ui.type(screen.getByRole("searchbox", { name: "Search users" }), query);

    expect(screen.getAllByRole("button", { name: /^Change role for/ }).map((b) => b.getAttribute("aria-label"))).toEqual([
      "Change role for Gül Ak",
    ]);
  });
});

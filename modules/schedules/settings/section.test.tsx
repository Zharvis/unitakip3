import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { SettingsEditorScope } from "@/components/settings-editor";
import type { ActionState } from "@/lib/action";
import type { SettingsSectionProps } from "@/modules/registry";
import { testI18n } from "@/test/i18n";
import { SchedulesSettings } from "./section";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const state = vi.hoisted(() => ({ holidayMode: false, sent: [] as [string, Record<string, FormDataEntryValue>][] }));
const act = (name: string) => async (_: ActionState, form: FormData): Promise<ActionState> => {
  state.sent.push([name, Object.fromEntries(form)]);
  return { ok: true };
};
vi.mock("../data", () => ({
  getSettings: async () => ({ holiday_mode: state.holidayMode, uni_plans_expected_from: "2026-09-01" }),
  getLocations: async () => [
    { id: 1, name: "Facility", color: "#336699", role: "facility" },
    { id: 5, name: "Gym", color: "#993366", role: null },
  ],
}));
vi.mock("../holiday", () => ({
  list: async () => [{ id: 4, firstDay: "2999-07-01", lastDay: "2999-08-15", name: "Summer" }],
}));
vi.mock("./actions", () => ({
  setHolidayMode: (p: ActionState, f: FormData) => act("holidayMode")(p, f),
  setUniPlansExpectedFrom: (p: ActionState, f: FormData) => act("expectedFrom")(p, f),
}));
vi.mock("./holiday-period-actions", () => ({
  createHolidayPeriod: (p: ActionState, f: FormData) => act("createPeriod")(p, f),
  updateHolidayPeriod: (p: ActionState, f: FormData) => act("updatePeriod")(p, f),
  deleteHolidayPeriod: (p: ActionState, f: FormData) => act("deletePeriod")(p, f),
}));
vi.mock("./location-actions", () => ({
  createLocation: (p: ActionState, f: FormData) => act("createLocation")(p, f),
  updateLocation: (p: ActionState, f: FormData) => act("updateLocation")(p, f),
  deleteLocation: (p: ActionState, f: FormData) => act("deleteLocation")(p, f),
}));

beforeEach(() => {
  state.holidayMode = false;
  state.sent.length = 0;
});

async function settings(role: "facility_admin" | "staff" = "facility_admin") {
  const props = { supabase: {}, i18n: testI18n(), viewer: { role } } as unknown as SettingsSectionProps;
  render(<SettingsEditorScope>{await SchedulesSettings(props)}</SettingsEditorScope>);
  return userEvent.setup();
}

/** Opens the editor of the row whose Edit button is named `edit` and returns the editor. */
async function openEditor(user: ReturnType<typeof userEvent.setup>, edit: string | RegExp) {
  const button = screen.getByRole("button", { name: edit });
  await user.click(button);
  return document.getElementById(button.getAttribute("aria-controls")!)!;
}

test.each([
  { now: false, dialog: "Turn on Holiday mode?", confirm: "Turn on", sent: "true", after: true },
  { now: true, dialog: "Turn off Holiday mode?", confirm: "Turn off", sent: "false", after: false },
])("Holiday mode is one switch; flipping it from $now asks first, then sends on=$sent", async ({ now, dialog, confirm, sent, after }) => {
  state.holidayMode = now;
  const user = await settings();
  expect(screen.queryByRole("button", { name: "Edit Holiday mode" })).toBeNull();
  const toggle = screen.getByRole("switch", { name: "Holiday mode" });
  expect(toggle.getAttribute("aria-checked")).toBe(String(now));

  await user.click(toggle);
  const question = await screen.findByRole("alertdialog", { name: dialog });
  expect(question.textContent).toMatch(now ? /uni plans count again/i : /every student’s uni plan is paused/i);
  expect(state.sent).toEqual([]);

  await user.click(within(question).getByRole("button", { name: confirm }));
  await waitFor(() => expect(state.sent).toEqual([["holidayMode", { on: sent }]]));
  expect(screen.getByRole("switch", { name: "Holiday mode" }).getAttribute("aria-checked")).toBe(String(after));
});

test("cancelling the question leaves Holiday mode as it was and sends nothing", async () => {
  const user = await settings();
  await user.click(screen.getByRole("switch", { name: "Holiday mode" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }));

  expect(screen.getByRole("switch", { name: "Holiday mode" }).getAttribute("aria-checked")).toBe("false");
  expect(state.sent).toEqual([]);
});

test("staff who aren't admins see Holiday mode's state, not a switch", async () => {
  state.holidayMode = true;
  await settings("staff");
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.getByText("On")).toBeTruthy();
});

test("a location's editor names its fields and sends its id, name and colour", async () => {
  const user = await settings();
  const editor = await openEditor(user, "Edit Gym");

  const name = within(editor).getByRole<HTMLInputElement>("textbox", { name: "Name" });
  expect(name.value).toBe("Gym");
  expect(name.required).toBe(true);
  expect(within(editor).getByRole("button", { name: "Colour" })).toBeTruthy();

  await user.clear(name);
  await user.type(name, "Sports hall");
  await user.click(within(editor).getByRole("button", { name: "Save" }));

  await waitFor(() => expect(state.sent).toEqual([["updateLocation", { id: "5", name: "Sports hall", color: "#993366" }]]));
});

test("a Holiday period's editor names its three fields and sends them with its id", async () => {
  const user = await settings();
  const editor = await openEditor(user, /^Edit .*Summer/);

  const fields = ["First day", "Last day", "Name"].map(
    (label) => within(editor).getByRole<HTMLInputElement>("textbox", { name: label }).value,
  );
  expect(fields).toEqual(["01/07/2999", "15/08/2999", "Summer"]);

  await user.type(within(editor).getByRole("textbox", { name: "Name" }), " break");
  await user.click(within(editor).getByRole("button", { name: "Save" }));

  await waitFor(() =>
    expect(state.sent).toEqual([["updatePeriod", { id: "4", first_day: "2999-07-01", last_day: "2999-08-15", name: "Summer break" }]]),
  );
});

test("the Uni plans expected from date is a labelled date field", async () => {
  const user = await settings();
  const editor = await openEditor(user, "Edit Uni plans expected from");

  expect(within(editor).getByRole<HTMLInputElement>("textbox", { name: "Uni plans expected from" }).value).toBe("01/09/2026");
});

test("staff who aren't admins get no Edit or Add buttons", async () => {
  await settings("staff");
  expect(screen.queryAllByRole("button")).toEqual([]);
});

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { SettingsEditorScope } from "@/components/settings-editor";
import type { ActionState } from "@/lib/action";
import type { DutyArea, DutyType } from "../duty-types-validation";
import { DutyTypeForm } from "./duty-type-form";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const sent: { action: string; form: Record<string, FormDataEntryValue> }[] = [];
vi.mock("./actions", () => {
  const record = (action: string) => async (_: ActionState, form: FormData): Promise<ActionState> => {
    sent.push({ action, form: Object.fromEntries(form) });
    return { ok: true };
  };
  return { addDutyType: record("add"), updateDutyType: record("update") };
});
beforeEach(() => void (sent.length = 0));

const AREAS = [
  { id: 1, name: "House" },
  { id: 2, name: "Garden" },
] as DutyArea[];

function setup(entry?: DutyType) {
  render(
    <SettingsEditorScope>
      <DutyTypeForm entry={entry} areas={AREAS} defaultAreaId={1} existingCodes={["KD"]} />
    </SettingsEditorScope>,
  );
  return userEvent.setup();
}

test("a new Duty type gets a suggested code, the default area, and submits every field", async () => {
  const user = setup();
  const code = screen.getByRole<HTMLInputElement>("textbox", { name: "Code" });
  expect(screen.getByRole("combobox", { name: "Area" }).textContent).toBe("House");

  await user.type(screen.getByRole("textbox", { name: "Duty name" }), "Kitchen duty");
  expect(code.value).toBe("KD2");

  await user.type(screen.getByRole("textbox", { name: "Instructions (optional)" }), "Wipe the tables.");
  await user.click(screen.getByRole("combobox", { name: "Area" }));
  await user.click(await screen.findByRole("option", { name: "Garden" }));
  await user.click(screen.getByRole("button", { name: "Add" }));

  await waitFor(() =>
    expect(sent).toEqual([
      {
        action: "add",
        form: { kind: "duty", name: "Kitchen duty", code: "KD2", areaId: "2", description: "Wipe the tables." },
      },
    ]),
  );
});

test("a code the Admin typed is not replaced by renaming", async () => {
  const user = setup();
  const code = screen.getByRole<HTMLInputElement>("textbox", { name: "Code" });
  await user.type(code, "XY");
  await user.type(screen.getByRole("textbox", { name: "Duty name" }), "Kitchen duty");
  expect(code.value).toBe("XY");
});

test("an existing Duty type starts from its values and saves with its id", async () => {
  const user = setup({
    id: 8,
    name: "Hallway",
    code: "HA",
    description: "Sweep.",
    kind: "duty",
    areaId: 2,
    areaName: "Garden",
    areaPosition: 1,
    position: 0,
    retiredAt: null,
  });
  expect(screen.getByRole("combobox", { name: "Area" }).textContent).toBe("Garden");
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Code" }).value).toBe("HA");

  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(sent).toEqual([
      { action: "update", form: { id: "8", name: "Hallway", code: "HA", areaId: "2", description: "Sweep." } },
    ]),
  );
});

test("choosing Rep hides the area and adds a Rep", async () => {
  const user = setup();
  await user.click(screen.getByRole("radio", { name: "Rep" }));
  expect(screen.queryByRole("combobox", { name: "Area" })).toBeNull();

  await user.type(screen.getByRole("textbox", { name: "Duty name" }), "Floor rep");
  await user.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() =>
    expect(sent).toEqual([{ action: "add", form: { kind: "rep", name: "Floor rep", code: "FR", description: "" } }]),
  );
});

test("an existing Rep offers no kind choice and no area", async () => {
  const user = setup({
    id: 9,
    name: "Floor rep",
    code: "FR",
    description: null,
    kind: "rep",
    areaId: null,
    areaName: null,
    areaPosition: null,
    position: 1,
    retiredAt: null,
  });
  expect(screen.queryByRole("radio", { name: "Rep" })).toBeNull();
  expect(screen.queryByRole("combobox", { name: "Area" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(sent).toEqual([{ action: "update", form: { id: "9", name: "Floor rep", code: "FR", description: "" } }]),
  );
});

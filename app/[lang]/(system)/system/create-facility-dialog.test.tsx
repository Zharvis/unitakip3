import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { CreateFacilityDialog } from "./create-facility-dialog";

const mocks = vi.hoisted(() => ({
  createFacilityAction: vi.fn<(_prev: ActionState, form: FormData) => Promise<ActionState>>(),
}));

vi.mock("./actions", () => ({
  createFacilityAction: mocks.createFacilityAction,
}));
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

beforeEach(() => {
  mocks.createFacilityAction.mockReset();
});

const SAMPLE_FACILITIES = [
  { id: 10, name: "Maple House", isActive: true },
  { id: 11, name: "Cedar House", isActive: false },
];

describe("CreateFacilityDialog", () => {
  test("opens Create facility dialog, defaults to Blank defaults, surfaces errors, and closes on success", async () => {
    const ui = userEvent.setup();
    mocks.createFacilityAction
      .mockResolvedValueOnce({ error: { key: "errors.nameRequired" } })
      .mockResolvedValueOnce({ ok: true });

    render(<CreateFacilityDialog facilities={SAMPLE_FACILITIES} />);

    await ui.click(screen.getByRole("button", { name: "Create facility" }));
    const dialog = await screen.findByRole("dialog", { name: "Create facility" });
    expect(dialog).toBeTruthy();

    const copySelect = screen.getByRole("combobox", { name: "Copy settings from" });
    expect(copySelect.textContent).toContain("Blank defaults");

    const input = screen.getByRole("textbox", { name: "Facility name" });
    await ui.type(input, "Oak");
    await ui.click(screen.getByRole("button", { name: "Create" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Enter a name.");
    expect(mocks.createFacilityAction).toHaveBeenCalledTimes(1);
    expect(mocks.createFacilityAction.mock.calls[0][1].get("name")).toBe("Oak");
    expect(mocks.createFacilityAction.mock.calls[0][1].get("source_facility_id")).toBe("");

    await ui.clear(input);
    await ui.type(input, "Oak House");
    await ui.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.createFacilityAction).toHaveBeenCalledTimes(2);
    expect(mocks.createFacilityAction.mock.calls[1][1].get("name")).toBe("Oak House");
    expect(mocks.createFacilityAction.mock.calls[1][1].get("source_facility_id")).toBe("");
  });

  test("lets System admin choose an active or inactive existing Facility to copy settings from", async () => {
    const ui = userEvent.setup();
    mocks.createFacilityAction.mockResolvedValue({ ok: true });

    render(<CreateFacilityDialog facilities={SAMPLE_FACILITIES} />);

    await ui.click(screen.getByRole("button", { name: "Create facility" }));
    await ui.type(screen.getByRole("textbox", { name: "Facility name" }), "Birch House");

    await ui.click(screen.getByRole("combobox", { name: "Copy settings from" }));
    expect(await screen.findByRole("option", { name: "Maple House" })).toBeTruthy();
    await ui.click(await screen.findByRole("option", { name: "Cedar House (Inactive)" }));

    await ui.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(mocks.createFacilityAction).toHaveBeenCalledTimes(1);
    expect(mocks.createFacilityAction.mock.calls[0][1].get("name")).toBe("Birch House");
    expect(mocks.createFacilityAction.mock.calls[0][1].get("source_facility_id")).toBe("11");
  });
});

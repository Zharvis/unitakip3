import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import type { SystemFacility } from "@/lib/system";
import { FacilityControls } from "./facility-controls";

const actions = vi.hoisted(() => ({
  renameFacilityAction: vi.fn<(_prev: ActionState, form: FormData) => Promise<ActionState>>(),
  setFacilityActiveAction: vi.fn(async () => ({})),
  regenerateFacilityCodeAction: vi.fn(async () => ({ code: "W9X8Y7Z6" })),
}));

vi.mock("./actions", () => actions);
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const FACILITY: SystemFacility = {
  id: 4,
  publicId: "k9x2m8",
  name: "Oak House",
  joinCode: "ABCD2345",
  isActive: true,
  createdAt: "2026-09-01T00:00:00Z",
};

beforeEach(() => {
  actions.renameFacilityAction.mockReset();
  actions.renameFacilityAction.mockResolvedValue({ ok: true });
  actions.setFacilityActiveAction.mockClear();
  actions.regenerateFacilityCodeAction.mockClear();
});

describe("FacilityControls", () => {
  test("renames facility via EditableCard and has no hard-delete button", async () => {
    const ui = userEvent.setup();
    render(<FacilityControls facility={FACILITY} />);

    expect(screen.queryByRole("button", { name: /delete/i })).toBeNull();
    expect(screen.getByText("Oak House")).toBeTruthy();

    await ui.click(screen.getByRole("button", { name: "Edit" }));
    const input = screen.getByRole("textbox", { name: "Facility name" });
    await ui.clear(input);
    await ui.type(input, "Oak North");
    await ui.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(actions.renameFacilityAction).toHaveBeenCalledTimes(1));
    expect(actions.renameFacilityAction.mock.calls[0][1].get("id")).toBe("4");
    expect(actions.renameFacilityAction.mock.calls[0][1].get("name")).toBe("Oak North");
  });

  test("deactivates and reactivates via ConfirmDialog", async () => {
    const ui = userEvent.setup();
    const { rerender } = render(<FacilityControls facility={FACILITY} />);

    await ui.click(screen.getByRole("button", { name: "Deactivate" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Deactivate Oak House?" });
    await ui.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(actions.setFacilityActiveAction).not.toHaveBeenCalled();

    await ui.click(screen.getByRole("button", { name: "Deactivate" }));
    await ui.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Deactivate" }));
    await waitFor(() => expect(actions.setFacilityActiveAction).toHaveBeenCalledExactlyOnceWith(4, false));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

    rerender(<FacilityControls facility={{ ...FACILITY, isActive: false }} />);
    const reactivateBtn = screen.getByRole<HTMLButtonElement>("button", { name: "Reactivate" });
    await waitFor(() => expect(reactivateBtn.disabled).toBe(false));
    await ui.click(reactivateBtn);
    await ui.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Reactivate" }));
    await waitFor(() => expect(actions.setFacilityActiveAction).toHaveBeenCalledWith(4, true));
  });

  test("displays formatted Facility code and regenerates via ConfirmDialog", async () => {
    const ui = userEvent.setup();
    render(<FacilityControls facility={FACILITY} />);

    expect(screen.getByText("ABCD-2345")).toBeTruthy();

    await ui.click(screen.getByRole("button", { name: "Regenerate" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Regenerate facility code?" });
    await ui.click(within(dialog).getByRole("button", { name: "Regenerate" }));

    await waitFor(() => expect(actions.regenerateFacilityCodeAction).toHaveBeenCalledExactlyOnceWith(4));
    expect(await screen.findByText("W9X8-Y7Z6")).toBeTruthy();
  });
});

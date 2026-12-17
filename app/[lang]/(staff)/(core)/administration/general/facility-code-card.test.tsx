import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { RegenerateFacilityCodeResult } from "./facility-actions";
import { FacilityCodeRow } from "./facility-code-card";

const mocks = vi.hoisted(() => ({
  regenerateFacilityCode: vi.fn(async (): Promise<RegenerateFacilityCodeResult> => ({ code: "W7R3N5Q2" })),
}));

vi.mock("./facility-actions", () => ({
  regenerateFacilityCode: mocks.regenerateFacilityCode,
}));

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

beforeEach(() => {
  mocks.regenerateFacilityCode.mockReset();
  mocks.regenerateFacilityCode.mockResolvedValue({ code: "W7R3N5Q2" });
});

test("displays the formatted XXXX-XXXX Facility code and copies it to clipboard", async () => {
  const user = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, "writeText");
  render(<FacilityCodeRow initialCode="K9X2M8P4" />);

  expect(screen.getByText("K9X2-M8P4")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Copy facility code" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith("K9X2-M8P4"));
  expect(screen.getByText("Copied")).toBeTruthy();
});

test("asks via ConfirmDialog before regenerating the Facility code and updates on confirm", async () => {
  const user = userEvent.setup();
  render(<FacilityCodeRow initialCode="K9X2M8P4" />);

  await user.click(screen.getByRole("button", { name: "Regenerate" }));
  const dialog = await screen.findByRole("alertdialog", { name: "Regenerate facility code?" });
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(mocks.regenerateFacilityCode).not.toHaveBeenCalled();
  expect(screen.getByText("K9X2-M8P4")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Regenerate" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Regenerate" }));

  await waitFor(() => expect(mocks.regenerateFacilityCode).toHaveBeenCalledOnce());
  expect(await screen.findByText("W7R3-N5Q2")).toBeTruthy();
  expect(screen.queryByText("K9X2-M8P4")).toBeNull();
  expect(await screen.findByText("Facility code regenerated")).toBeTruthy();
});

test("keeps the previous code and shows an error toast if regeneration fails", async () => {
  mocks.regenerateFacilityCode.mockResolvedValueOnce({ error: { key: "errors.forbidden" } });
  const user = userEvent.setup();
  render(<FacilityCodeRow initialCode="K9X2M8P4" />);

  await user.click(screen.getByRole("button", { name: "Regenerate" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Regenerate" }));

  expect(await screen.findByText("You don't have permission to do this.")).toBeTruthy();
  expect(screen.getByText("K9X2-M8P4")).toBeTruthy();
});

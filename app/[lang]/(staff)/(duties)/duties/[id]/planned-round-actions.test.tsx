import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { PlannedRoundActions } from "./planned-round-actions";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const { sent, recorder } = vi.hoisted(() => {
  const sent: [string, Record<string, FormDataEntryValue>][] = [];
  const recorder = (name: string) => async (_: ActionState, form: FormData): Promise<ActionState> => {
    sent.push([name, Object.fromEntries(form)]);
    return { error: { key: "duties.errors.planChanged" } };
  };
  return { sent, recorder };
});
vi.mock("../actions", () => ({
  publishPlannedRoundNowAction: recorder("publishNow"),
  unschedulePlannedRoundAction: recorder("unschedule"),
  deletePlannedRoundAction: recorder("delete"),
}));
beforeEach(() => void (sent.length = 0));

const props = { planId: 42, expectedUpdatedAt: "2099-01-01T10:00:00Z", roundTitle: "March" };

test.each([
  ["Publish now", "Publish this round now?", "Publish now", "publishNow"],
  ["Back to draft", "Back to draft", "Back to draft", "unschedule"],
  ["Delete", "Delete this planned round?", "Delete round", "delete"],
])("%s asks first, then sends the round and the time it was loaded", async (open, title, confirm, action) => {
  const user = userEvent.setup();
  render(<PlannedRoundActions {...props} draftOpen={false} />);
  await user.click(screen.getByRole("button", { name: open }));
  const dialog = await screen.findByRole("dialog", { name: title });
  expect(dialog.textContent).toContain("March");

  const buttons = screen.getAllByRole("button", { name: confirm });
  await user.click(buttons[buttons.length - 1]);

  expect((await screen.findByRole("alert")).textContent).toContain("Someone else changed this duty plan");
  expect(sent).toEqual([[action, { planId: "42", expectedUpdatedAt: "2099-01-01T10:00:00Z" }]]);
});

test("Back to draft is unavailable while another draft is open, and says why", () => {
  render(<PlannedRoundActions {...props} draftOpen />);
  expect((screen.getByRole("button", { name: "Back to draft" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("Another draft is open. Publish, schedule or discard it first.")).toBeTruthy();
});

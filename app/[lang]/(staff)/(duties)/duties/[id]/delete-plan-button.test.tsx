import { render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { DeletePlanButton } from "./delete-plan-button";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const sent: Record<string, FormDataEntryValue>[] = [];
vi.mock("../actions", () => ({
  deleteArchivedPlanAction: async (_: ActionState, form: FormData): Promise<ActionState> => {
    sent.push(Object.fromEntries(form));
    return { error: { key: "duties.errors.planChanged" } };
  },
}));
beforeEach(() => void (sent.length = 0));

async function open() {
  const user = userEvent.setup();
  render(<DeletePlanButton planId={42} expectedUpdatedAt="2026-12-01T10:00:00Z" roundTitle="Round 3" />);
  const opener = screen.getByRole("button", { name: "Delete" });
  await user.click(opener);
  const dialog = await screen.findByRole("dialog", { name: "Delete this round?" });
  return { user, opener, dialog };
}

test.each<[string, (user: UserEvent) => Promise<void>]>([
  ["Cancel", (user) => user.click(screen.getByRole("button", { name: "Cancel" }))],
  ["Escape", (user) => user.keyboard("{Escape}")],
])("%s closes the question without deleting, with focus back on Delete", async (_, dismiss) => {
  const { user, opener, dialog } = await open();
  expect(dialog.textContent).toContain("Round 3");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" })));

  await dismiss(user);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sent).toEqual([]);
  expect(document.activeElement).toBe(opener);
});

test("confirming sends the plan and the time it was loaded; a refusal shows in the dialog", async () => {
  const { user } = await open();
  await user.click(screen.getByRole("button", { name: "Delete round" }));

  expect((await screen.findByRole("alert")).textContent).toBe("Someone else changed this duty plan after you opened it. Reload the page and try again.");
  expect(sent).toEqual([{ planId: "42", expectedUpdatedAt: "2026-12-01T10:00:00Z" }]);
  expect(screen.getByRole("dialog")).toBeTruthy();
});

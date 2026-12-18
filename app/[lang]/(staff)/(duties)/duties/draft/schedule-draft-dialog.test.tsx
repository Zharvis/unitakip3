import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { ScheduleDraftDialog } from "./schedule-draft-dialog";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const sent: Record<string, FormDataEntryValue>[] = [];
vi.mock("../actions", () => ({
  scheduleDraftAction: async (_: ActionState, form: FormData): Promise<ActionState> => {
    sent.push(Object.fromEntries(form));
    return { error: { key: "duties.errors.plannedRoundTimeTaken" } };
  },
}));
beforeEach(() => void (sent.length = 0));

test("picking a Cycle schedules the draft for midnight on its first day; a refusal shows in the dialog", async () => {
  const user = userEvent.setup();
  render(
    <ScheduleDraftDialog
      upcomingCycles={[{ id: 7, firstDay: "2099-02-01", lastDay: "2099-02-28" }]}
      onClose={() => {}}
    />,
  );
  await screen.findByRole("dialog", { name: "Schedule this draft" });

  await user.click(screen.getByRole("combobox", { name: "Cycle" }));
  await user.click(await screen.findByRole("option", { name: "01/02/2099 – 28/02/2099" }));
  await user.click(screen.getByRole("button", { name: "Schedule" }));

  expect((await screen.findByRole("alert")).textContent).toBe("Another plan is already scheduled to publish at this time.");
  expect(sent).toEqual([{ publishAt: "2099-02-01T00:00" }]);
});

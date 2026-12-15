import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { PlanChange } from "@/modules/duties/plans-model";
import { PlanChangeDialog } from "./plan-change-dialog";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const CHANGE = {
  unchanged: false,
  title: { before: null, after: "December" },
  publishedAt: null,
  students: [{ studentId: 1, addedDutyTypeIds: [1], removedDutyTypeIds: [] }],
  notifiedStudentIds: [1],
} as unknown as PlanChange;

function setup(props: Partial<React.ComponentProps<typeof PlanChangeDialog>> = {}) {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  render(
    <PlanChangeDialog
      change={CHANGE}
      students={[{ id: 1, firstName: "Ada", lastName: "Lovelace", isActive: true, groupIds: [] }]}
      dutyTypes={[]}
      formatFullName={(s) => `${s.firstName} ${s.lastName}`}
      saving={false}
      error={null}
      onConfirm={onConfirm}
      onClose={onClose}
      {...props}
    />,
  );
  return { onConfirm, onClose, user: userEvent.setup() };
}

test("it lists the change, starts on Cancel, and each button does its own thing", async () => {
  const { user, onConfirm, onClose } = setup();
  const dialog = await screen.findByRole("dialog", { name: "Save these changes?" });
  expect(dialog.textContent).toContain("December");
  expect(dialog.textContent).toContain("Ada Lovelace");
  const cancel = screen.getByRole("button", { name: "Cancel" });
  await waitFor(() => expect(document.activeElement).toBe(cancel));

  await user.click(cancel);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onConfirm).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Save changes" }));
  expect(onConfirm).toHaveBeenCalledTimes(1);

  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(2);
});

test("while saving the confirm button is disabled, and a refusal shows in the dialog", async () => {
  const { user, onConfirm } = setup({ saving: true, error: { key: "duties.errors.planChanged" } });
  await screen.findByRole("dialog");
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save changes" });
  expect(save.disabled).toBe(true);
  await user.click(save);
  expect(onConfirm).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toBe("Someone else changed this duty plan after you opened it. Reload the page and try again.");
});

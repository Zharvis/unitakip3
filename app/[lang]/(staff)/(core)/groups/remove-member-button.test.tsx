import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { ToastHost } from "@/components/toast-host";
import en from "@/locales/en/messages.json";
import { RemoveMemberButton } from "./remove-member-button";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const actions = vi.hoisted(() => ({
  removeMember: vi.fn<(groupId: number, studentId: number) => Promise<ActionState>>(async () => ({ ok: true })),
  restoreMember: vi.fn<(groupId: number, studentId: number) => Promise<ActionState>>(async () => ({ ok: true })),
}));
vi.mock("./actions", () => actions);

beforeEach(() => {
  actions.removeMember.mockClear();
  actions.restoreMember.mockClear();
});

const setup = () => {
  const user = userEvent.setup();
  render(
    <ToastHost>
      <RemoveMemberButton groupId={4} groupName="Choir" studentId={9} name="Ali Kaya" />
    </ToastHost>,
  );
  return user;
};

test("removing a member acts at once, with no question, and Undo gives the membership back", async () => {
  const user = setup();

  await user.click(screen.getByRole("button", { name: "Remove member" }));

  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(actions.removeMember).toHaveBeenCalledExactlyOnceWith(4, 9);
  expect(await screen.findByText("Ali Kaya is no longer a member of Choir")).toBeTruthy();
  expect(actions.restoreMember).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Undo" }));

  expect(actions.restoreMember).toHaveBeenCalledExactlyOnceWith(4, 9);
  expect(await screen.findByText("Undone")).toBeTruthy();
});

test("a removal that fails says so, with no Undo", async () => {
  actions.removeMember.mockResolvedValueOnce({ error: { key: "errors.invalidSelection" } });
  const user = setup();

  await user.click(screen.getByRole("button", { name: "Remove member" }));

  expect(await screen.findByText(en.errors.invalidSelection)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
});

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { SubmissionDecision } from "@/modules/schedules/components/submission-decision";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const sent: [string, Record<string, FormDataEntryValue>][] = [];
const act = (name: string) => async (_: ActionState, form: FormData): Promise<ActionState> => {
  sent.push([name, Object.fromEntries(form)]);
  return { ok: true };
};
vi.mock("@/app/[lang]/(staff)/(schedules)/submissions/actions", () => ({
  confirmSubmission: (prev: ActionState, form: FormData) => act("confirm")(prev, form),
  rejectSubmission: (prev: ActionState, form: FormData) => act("reject")(prev, form),
}));

beforeEach(() => {
  sent.length = 0;
});

test.each<[string, (user: UserEvent, question: HTMLElement) => Promise<void>, unknown[]]>([
  ["Cancel", (user, q) => user.click(within(q).getByRole("button", { name: "Cancel" })), []],
  ["Escape", (user) => user.keyboard("{Escape}"), []],
  ["Confirm", (user, q) => user.click(within(q).getByRole("button", { name: "Confirm" })), [["confirm", { id: "12" }]]],
])("confirming a submission asks first; answered with %s", async (_, answer, expected) => {
  const user = userEvent.setup();
  render(<SubmissionDecision id={12} name="Ada" />);
  const confirm = screen.getByRole("button", { name: "Confirm" });

  await user.click(confirm);
  const question = await screen.findByRole("alertdialog", { name: "Replace Ada’s uni plan with the submitted one?" });
  expect(sent).toEqual([]);

  await answer(user, question);

  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() => expect(sent).toEqual(expected));
  // While the confirmed action runs, its button is disabled and can't take the focus back.
  if (expected.length === 0) expect(document.activeElement).toBe(confirm);
});

test.each([
  { typed: "", reason: "" },
  { typed: "Wrong term", reason: "Wrong term" },
])("rejecting sends the optional reason '$typed' without asking", async ({ typed, reason }) => {
  const user = userEvent.setup();
  render(<SubmissionDecision id={12} name="Ada" />);

  if (typed) await user.type(screen.getByRole("textbox", { name: "Reason for rejecting" }), typed);
  await user.click(screen.getByRole("button", { name: "Reject" }));

  await waitFor(() => expect(sent).toEqual([["reject", { id: "12", reason }]]));
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

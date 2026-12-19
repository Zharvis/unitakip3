import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { SubmitButton } from "@/components/action-form";
import type { ActionState } from "@/lib/action";
import { SaveStatus, SaveStatusProvider, SavingActionForm, useSaveTracker } from "@/modules/schedules/components/save-status";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

function deferred() {
  let resolve!: (value: ActionState) => void;
  const promise = new Promise<ActionState>((r) => (resolve = r));
  return { promise, resolve };
}

/** Another change on the page (an entry, the Travel time), tracked the same way. */
function OtherChange({ call }: { call: () => Promise<ActionState> }) {
  const track = useSaveTracker();
  return (
    <button type="button" onClick={() => void track(call)}>
      Other
    </button>
  );
}

function setup(action: () => Promise<ActionState>, other: () => Promise<ActionState> = async () => ({ ok: true })) {
  render(
    <SaveStatusProvider>
      <SaveStatus />
      <SavingActionForm action={action}>
        <SubmitButton>Pause</SubmitButton>
      </SavingActionForm>
      <OtherChange call={other} />
    </SaveStatusProvider>,
  );
  const status = () => screen.getByRole("status").textContent;
  // While it is pending the button shows a spinner instead of its label.
  const pause = screen.getByRole("button", { name: "Pause" });
  return { user: userEvent.setup(), status, pause };
}

test("a form's change shows as saving, then as saved", async () => {
  const answer = deferred();
  const { user, status, pause } = setup(() => answer.promise);
  await user.click(pause);
  await waitFor(() => expect(status()).toBe("Saving…"));
  answer.resolve({ ok: true });
  await waitFor(() => expect(status()).toBe("Saved"));
});

test.each<[string, () => Promise<ActionState>]>([
  ["a refused change", async () => ({ error: { key: "errors.unsaved" } })],
  ["a call that gets no answer", () => Promise.reject(new Error("offline"))],
])("%s shows as not saved, with the error at the form", async (_, action) => {
  const { user, status, pause } = setup(action);
  await user.click(pause);
  await screen.findByRole("alert");
  expect(status()).toBe("Not saved");
});

test("a form's change that saves while another is under way still shows as saving", async () => {
  const other = deferred();
  const { user, status, pause } = setup(async () => ({ ok: true }), () => other.promise);
  await user.click(screen.getByRole("button", { name: "Other" }));
  await user.click(pause);
  await waitFor(() => expect(pause.hasAttribute("disabled")).toBe(false));
  expect(status()).toBe("Saving…");
  other.resolve({ ok: true });
  await waitFor(() => expect(status()).toBe("Saved"));
});

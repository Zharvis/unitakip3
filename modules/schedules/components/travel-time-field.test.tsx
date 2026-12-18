import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { SaveStatus, SaveStatusProvider } from "@/modules/schedules/components/save-status";
import { TravelTimeField } from "@/modules/schedules/components/travel-time-field";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

function setup(minutes: number | null, result: ActionState = { ok: true }) {
  const action = vi.fn<(prev: ActionState, form: FormData) => Promise<ActionState>>(async () => result);
  render(
    <SaveStatusProvider>
      <SaveStatus />
      <TravelTimeField studentId={7} minutes={minutes} range={{ min: 1, max: 180 }} action={action} />
    </SaveStatusProvider>,
  );
  const sent = () => action.mock.calls.map(([, form]) => [form.get("id"), form.get("travel_minutes")]);
  return { user: userEvent.setup(), action, sent, input: screen.getByRole("textbox", { name: "Travel time" }) };
}

test.each<[string, number | null, string, string]>([
  ["a typed value, once committed", null, "45{Tab}", "45"],
  ["a cleared value", 30, "{Backspace}{Backspace}{Tab}", ""],
])("%s saves straight away and shows as saved, with no save button", async (_, minutes, keys, value) => {
  const { user, sent, input } = setup(minutes);
  expect(screen.getByRole("status").textContent).toBe("Changes save automatically");

  await user.click(input);
  await user.keyboard(keys);

  await waitFor(() => expect(sent()).toEqual([["7", value]]));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Saved"));
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
});

test("a step button press saves the stepped value", async () => {
  const { user, sent } = setup(30);
  await user.click(screen.getByRole("button", { name: "Increase" }));
  await waitFor(() => expect(sent()).toEqual([["7", "31"]]));
});

test("a refused value shows the error and as not saved", async () => {
  const { user, input } = setup(null, { error: { key: "errors.unsaved" } });
  await user.click(input);
  await user.keyboard("45{Tab}");
  await screen.findByRole("alert");
  expect(screen.getByRole("status").textContent).toBe("Not saved");
});

test("no travel time is said in full next to the field, not as a placeholder that could be cut off", () => {
  const { input } = setup(null);
  expect(input.getAttribute("placeholder")).toBeNull();
  expect(screen.getByText("not set yet")).toBeTruthy();
});

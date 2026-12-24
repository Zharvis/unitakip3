import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { MarkFields, TapField, WeightField } from "./mark-fields";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const submitted = () => Object.fromEntries(new FormData(document.querySelector("form")!));

function setupMark(entry?: { name: string; code: string }) {
  render(
    <form>
      <MarkFields entry={entry} takenCodes={["s"]} nameCaption="Mark name" />
    </form>,
  );
  return {
    user: userEvent.setup(),
    name: screen.getByRole<HTMLInputElement>("textbox", { name: "Mark name" }),
    code: screen.getByRole<HTMLInputElement>("textbox", { name: "Code" }),
  };
}

test("a new mark's code follows its name until the admin types one, and both are required", async () => {
  const { user, name, code } = setupMark();
  expect([name.required, code.required]).toEqual([true, true]);

  await user.type(name, "Sick");
  // "s" is taken, so the suggestion is the first two letters.
  expect(submitted()).toEqual({ name: "Sick", code: "si" });

  await user.clear(code);
  await user.type(code, "k");
  await user.type(name, " note");
  expect(submitted()).toEqual({ name: "Sick note", code: "k" });
});

test("renaming an existing mark leaves its code alone", async () => {
  const { user, name } = setupMark({ name: "Late", code: "l" });

  await user.clear(name);
  await user.type(name, "Tardy");

  expect(submitted()).toEqual({ name: "Tardy", code: "l" });
});

test("a form reset starts a new mark over: the code follows the name again", async () => {
  const { user, name, code } = setupMark();
  await user.type(name, "Late");
  await user.clear(code);
  await user.type(code, "x");

  act(() => document.querySelector("form")!.reset());
  await waitFor(() => expect(submitted()).toEqual({ name: "", code: "" }));
  // user-event still holds what it typed before the reset; clearing the field drops it.
  await user.clear(name);
  await user.type(name, "Trip");

  expect(submitted()).toEqual({ name: "Trip", code: "t" });
});

function setupWeight(weight: number | null, fixed = false) {
  render(
    <form>
      <WeightField weight={weight} fixed={fixed} />
    </form>,
  );
  return { user: userEvent.setup(), counts: screen.getByRole("switch", { name: "Counts toward attendance rate" }) };
}

test.each([
  { weight: 75, checked: "true", sent: { weight: "75" } },
  { weight: 0, checked: "true", sent: { weight: "0" } },
  { weight: null, checked: "false", sent: { weight: "" } },
])("a weight of $weight shows the switch $checked and submits $sent", ({ weight, checked, sent }) => {
  const { counts } = setupWeight(weight);

  expect(counts.getAttribute("aria-checked")).toBe(checked);
  expect(screen.queryAllByRole("slider")).toHaveLength(weight === null ? 0 : 1);
  expect(submitted()).toEqual(sent);
});

test("the switch turns counting off and on from the keyboard; on starts at the last value", async () => {
  const { user, counts } = setupWeight(60);

  counts.focus();
  await user.keyboard(" ");
  expect(counts.getAttribute("aria-checked")).toBe("false");
  expect(submitted()).toEqual({ weight: "" });

  await user.keyboard(" ");
  expect(submitted()).toEqual({ weight: "60" });
});

test.each([
  { keys: "{ArrowRight}", weight: "55", text: "55%" },
  { keys: "{ArrowLeft}{ArrowLeft}", weight: "40", text: "40%" },
  { keys: "{Home}", weight: "0", text: "0%" },
  { keys: "{End}", weight: "100", text: "100%" },
])("$keys on the weight slider submits $weight", async ({ keys, weight, text }) => {
  const { user } = setupWeight(50);
  const slider = screen.getByRole("slider", { name: "Weight" });

  slider.focus();
  await user.keyboard(keys);

  expect(submitted()).toEqual({ weight });
  expect(slider.getAttribute("aria-valuetext")).toBe(text);
  expect(screen.getByText(text, { selector: "output" })).toBeTruthy();
});

test("present and absent show their weight with both controls off, and submit nothing", () => {
  const { counts } = setupWeight(100, true);

  expect((counts as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole<HTMLInputElement>("slider", { name: "Weight" }).disabled).toBe(true);
  expect(submitted()).toEqual({});
});

function setupTap(onTap: boolean, fixed = false) {
  render(
    <form>
      <TapField onTap={onTap} fixed={fixed} />
    </form>,
  );
  return { user: userEvent.setup(), tap: screen.getByRole("switch", { name: "Give by tapping the name" }) };
}

test("the tap switch puts a mark on the tap order and takes it off", async () => {
  const { user, tap } = setupTap(false);
  expect(submitted()).toEqual({ on_tap: "false" });

  await user.click(tap);
  expect(submitted()).toEqual({ on_tap: "true" });

  await user.click(tap);
  expect(submitted()).toEqual({ on_tap: "false" });
});

test("present and absent show the tap switch on and locked, and submit nothing", () => {
  const { tap } = setupTap(true, true);

  expect(tap.getAttribute("aria-checked")).toBe("true");
  expect((tap as HTMLButtonElement).disabled).toBe(true);
  expect(submitted()).toEqual({});
});

import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ColorPicker } from "@/components/color-picker";
import { CHANNEL_B_SWATCHES } from "@/lib/color-swatches";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const submitted = () => Object.fromEntries(new FormData(document.querySelector("form")!));
const open = async (user: ReturnType<typeof userEvent.setup>, name = "Colour") => {
  await user.click(screen.getByRole("button", { name }));
  return screen.findByRole("dialog", { name });
};

test.each([
  { props: {}, name: "color", label: "Colour" },
  { props: { name: "mark_color", ariaLabel: "Mark colour" }, name: "mark_color", label: "Mark colour" },
])("it submits its default as lower-case #rrggbb under '$name' and is named '$label'", ({ props, name, label }) => {
  render(
    <form>
      <ColorPicker defaultValue=" #4B853E " {...props} />
    </form>,
  );

  expect(submitted()).toEqual({ [name]: "#4b853e" });
  const trigger = screen.getByRole("button", { name: label });
  expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(screen.getByRole("group", { name: label })).toBeTruthy();
});

test("picking a swatch submits its hex, closes the popover and returns focus to the button", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <ColorPicker defaultValue="#4b853e" />
    </form>,
  );

  const dialog = await open(user);
  const swatches = within(dialog).getAllByRole("option");
  expect(swatches).toHaveLength(CHANNEL_B_SWATCHES.length);
  expect(swatches.filter((s) => s.getAttribute("aria-selected") === "true").map((s) => s.getAttribute("aria-label"))).toEqual(["Green"]);
  expect(document.activeElement).toBe(within(dialog).getByRole("option", { name: "Green" }));

  await user.click(within(dialog).getByRole("option", { name: "Red" }));

  expect(submitted()).toEqual({ color: "#b94644" });
  expect(screen.queryByRole("dialog", { name: "Colour" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Colour" }));
});

test("swatches are one tab stop: arrows move, Enter picks, and the chosen one closes too", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <ColorPicker defaultValue="#4b853e" />
    </form>,
  );

  await open(user);
  await user.keyboard("{ArrowRight}{Enter}");
  expect(submitted()).toEqual({ color: "#7a892a" });
  expect(screen.queryByRole("dialog", { name: "Colour" })).toBeNull();

  const dialog = await open(user);
  await user.click(within(dialog).getByRole("option", { name: "Lime" }));
  expect(screen.queryByRole("dialog", { name: "Colour" })).toBeNull();
  expect(submitted()).toEqual({ color: "#7a892a" });
});

test.each([
  { typed: "#AB12CD", value: "#ab12cd" },
  { typed: "rgb(255 0 0)", value: "#ff0000" },
  { typed: "not a colour", value: "#4b853e" },
])("a custom colour typed as '$typed' submits '$value' and keeps the popover open", async ({ typed, value }) => {
  const user = userEvent.setup();
  render(
    <form>
      <ColorPicker defaultValue="#4b853e" />
    </form>,
  );

  const dialog = await open(user);
  const custom = within(dialog).getByRole("button", { name: "Custom colour" });
  expect(custom.getAttribute("aria-expanded")).toBe("false");
  await user.click(custom);
  expect(within(dialog).getByRole("slider", { name: "Saturation and brightness" })).toBeTruthy();
  expect(within(dialog).getByRole("slider", { name: "Hue" })).toBeTruthy();
  const code = within(dialog).getByRole<HTMLInputElement>("textbox", { name: "Colour code" });
  expect(code.value).toBe("#4b853e");

  await user.clear(code);
  await user.type(code, `${typed}{Enter}`);

  expect(submitted()).toEqual({ color: value });
  expect(code.value).toBe(value);
  expect(screen.getByRole("dialog", { name: "Colour" })).toBeTruthy();
});

test("Escape closes the popover back to the button, and a form reset restores the default", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <ColorPicker defaultValue="#4b853e" />
    </form>,
  );

  const dialog = await open(user);
  await user.click(within(dialog).getByRole("option", { name: "Slate" }));
  expect(submitted()).toEqual({ color: "#717171" });

  await open(user);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Colour" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Colour" }));

  await act(async () => {
    document.querySelector("form")!.reset();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(submitted()).toEqual({ color: "#4b853e" });
});

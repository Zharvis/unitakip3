import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { ThemePicker } from "@/components/theme-picker";

const theme = vi.hoisted(() => ({ choice: "light" as string | null, setTheme: vi.fn() }));

vi.mock("@/lib/i18n/client", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/lib/theme", () => ({
  THEME_CHOICES: ["light", "dark", "system"],
  useThemeChoice: () => theme.choice,
  setTheme: theme.setTheme,
  applyTheme: () => {},
}));

beforeEach(() => {
  theme.choice = "light";
  theme.setTheme.mockReset();
});

test.each([
  { choice: "light", checked: ["theme.light"] },
  { choice: "system", checked: ["theme.system"] },
  { choice: null, checked: [] },
])("with the stored choice $choice, the checked segment is $checked", ({ choice, checked }) => {
  theme.choice = choice;
  render(<ThemePicker />);

  expect(screen.getByRole("radiogroup", { name: "theme.label" })).toBeTruthy();
  const on = screen.getAllByRole("radio").filter((r) => r.getAttribute("aria-checked") === "true");
  expect(on.map((r) => r.getAttribute("aria-label"))).toEqual(checked);
});

test.each([
  { how: "a click on Dark", act: (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("radio", { name: "theme.dark" })), set: "dark" },
  { how: "ArrowRight from Light", act: async (user: ReturnType<typeof userEvent.setup>) => {
    screen.getByRole("radio", { name: "theme.light" }).focus();
    await user.keyboard("{ArrowRight}");
  }, set: "dark" },
  { how: "ArrowLeft from Light", act: async (user: ReturnType<typeof userEvent.setup>) => {
    screen.getByRole("radio", { name: "theme.light" }).focus();
    await user.keyboard("{ArrowLeft}");
  }, set: "system" },
])("$how sets the theme to $set", async ({ act, set }) => {
  const user = userEvent.setup();
  render(<ThemePicker />);

  await act(user);

  expect(theme.setTheme).toHaveBeenCalledExactlyOnceWith(set);
});

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { LanguageSwitcher } from "@/components/language-switcher";

const mocks = vi.hoisted(() => ({
  options: [] as { code: string; name: string }[],
  subscription: vi.fn(),
  syncLocale: vi.fn(),
  reload: vi.fn(),
}));

vi.mock("@/lib/i18n/client", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("@/lib/i18n/config", () => ({
  LOCALE_COOKIE: "locale",
  get localeOptions() {
    return mocks.options;
  },
}));
vi.mock("@/lib/push-client", () => ({ getCurrentPushSubscription: mocks.subscription }));
vi.mock("@/app/[lang]/inbox-actions", () => ({ syncPushLocaleAction: mocks.syncLocale }));

beforeEach(() => {
  mocks.options = [
    { code: "en", name: "English" },
    { code: "tr", name: "Türkçe" },
    { code: "de", name: "Deutsch" },
  ];
  mocks.subscription.mockReset().mockResolvedValue({ endpoint: "https://push.example/e" });
  mocks.syncLocale.mockReset().mockResolvedValue(undefined);
  mocks.reload.mockReset();
  vi.stubGlobal("location", { ...window.location, reload: mocks.reload });
  document.cookie = "locale=; max-age=0; path=/";
});

test.each([
  { variant: "pill" as const, shows: "EN" },
  { variant: "row" as const, shows: "common.languageEnglish" },
])("the $variant trigger is named Language and shows $shows", ({ variant, shows }) => {
  render(<LanguageSwitcher variant={variant} />);

  expect(screen.getByRole("combobox", { name: "common.language" }).textContent).toBe(shows);
});

test("lists every language by its own name, in its own language", async () => {
  const user = userEvent.setup();
  render(<LanguageSwitcher />);

  await user.click(screen.getByRole("combobox", { name: "common.language" }));

  const options = await screen.findAllByRole("option");
  expect(options.map((o) => [o.textContent, o.getAttribute("lang"), o.getAttribute("aria-selected")])).toEqual([
    ["English", "en", "true"],
    ["Türkçe", "tr", "false"],
    ["Deutsch", "de", "false"],
  ]);
});

test("picking a language stores it in the cookie, syncs this device's push locale and reloads", async () => {
  const user = userEvent.setup();
  render(<LanguageSwitcher />);

  await user.click(screen.getByRole("combobox", { name: "common.language" }));
  await user.click(await screen.findByRole("option", { name: "Türkçe" }));

  await waitFor(() => expect(mocks.reload).toHaveBeenCalledOnce());
  expect(document.cookie).toContain("locale=tr");
  expect(mocks.syncLocale).toHaveBeenCalledExactlyOnceWith("https://push.example/e", "tr");
});

test("picking the current language does nothing", async () => {
  const user = userEvent.setup();
  render(<LanguageSwitcher />);

  await user.click(screen.getByRole("combobox", { name: "common.language" }));
  await user.click(await screen.findByRole("option", { name: "English" }));

  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  expect(mocks.reload).not.toHaveBeenCalled();
  expect(document.cookie).not.toContain("locale=");
});

test("renders nothing when there is only one language", () => {
  mocks.options = [{ code: "en", name: "English" }];
  const { container } = render(<LanguageSwitcher />);

  expect(container.innerHTML).toBe("");
});

import { Component, type ReactNode } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { UserMenu } from "@/components/user-menu";
import { NavSlotLayoutProvider } from "@/components/nav-slot-layout";

const mocks = vi.hoisted(() => ({
  signOut: vi.fn(),
  promptInstall: vi.fn(),
  installMode: "none" as "none" | "prompt" | "ios",
  reminders: new Map<string, () => void>(),
  setTheme: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ href, ...props }: React.ComponentProps<"a">) => (
    <a
      href={href}
      {...props}
      onClick={(e) => {
        e.preventDefault();
        props.onClick?.(e);
      }}
    />
  ),
}));
vi.mock("@/lib/i18n/client", () => ({
  useI18n: () => ({ t: Object.assign((key: string) => key, { message: (m: { key: string }) => m.key }), locale: "en" }),
  useAppPath: () => "/administration/general",
}));
vi.mock("@/lib/i18n/config", () => ({ LOCALE_COOKIE: "locale", localeOptions: [] }));
vi.mock("@/app/[lang]/login/actions", () => ({ signOut: mocks.signOut }));
vi.mock("@/app/[lang]/inbox-actions", () => ({ saveSubscriptionAction: vi.fn(), syncPushLocaleAction: vi.fn() }));
vi.mock("@/lib/install-prompt", () => ({
  useInstallMode: () => mocks.installMode,
  useRunningAsApp: () => false,
  promptInstall: mocks.promptInstall,
}));
vi.mock("@/lib/push-client", () => ({
  subscribeCurrentDevice: vi.fn(),
  unsubscribeCurrentDevice: vi.fn(async () => "https://push.example/endpoint"),
  syncAppBadge: vi.fn(async () => {}),
  useNotificationPermission: () => "granted",
  getCurrentPushSubscription: vi.fn(async () => null),
}));
vi.mock("@/lib/reminder-client", () => ({
  useReminder: (kind: string, eligible: boolean, onRemind: () => void) => {
    if (eligible) mocks.reminders.set(kind, onRemind);
  },
}));
vi.mock("@/lib/device", () => ({ COARSE_POINTER: "(pointer: coarse)", useMediaQuery: () => true }));
vi.mock("@/lib/theme", () => ({
  THEME_CHOICES: ["light", "dark", "system"],
  useThemeChoice: () => "system",
  setTheme: mocks.setTheme,
  applyTheme: () => {},
}));

beforeEach(() => {
  mocks.signOut.mockReset();
  mocks.promptInstall.mockReset();
  mocks.setTheme.mockReset();
  mocks.installMode = "none";
  mocks.reminders.clear();
});

const trigger = () => screen.getByRole("button", { name: "nav.account" });

test("the avatar shows the initials and opens a named panel with the account and its actions", async () => {
  const user = userEvent.setup();
  render(<UserMenu name="Ada Lovelace" email="ada@example.com" facilityName="Oak House" isAdmin administration />);
  expect(trigger().textContent).toBe("AL");
  expect(trigger().getAttribute("aria-expanded")).toBe("false");

  await user.click(trigger());

  const panel = await screen.findByRole("dialog", { name: "Ada Lovelace" });
  expect(trigger().getAttribute("aria-expanded")).toBe("true");
  expect(panel.textContent).toContain("ada@example.com");
  expect(panel.textContent).toContain("Oak House");
  expect(panel.textContent).toContain("nav.roleAdmin");
  expect(screen.getByRole("link", { name: "nav.administration" }).getAttribute("href")).toBe("/administration");
  expect(screen.getByRole("link", { name: "nav.administration" }).getAttribute("aria-current")).toBe("page");
  expect(screen.getByRole("link", { name: "nav.settings" }).getAttribute("href")).toBe("/settings");
  expect(screen.getByRole("radiogroup", { name: "theme.label" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "nav.signOut" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "nav.installApp" })).toBeNull();
});

test("at the bottom of the sidebar the avatar is a full-width row with the name, opening the same panel", async () => {
  const user = userEvent.setup();
  render(
    <NavSlotLayoutProvider value="row">
      <UserMenu name="Ada Lovelace" email="ada@example.com" administration />
    </NavSlotLayoutProvider>,
  );
  expect(trigger().textContent).toBe("ALAda Lovelace");
  expect(trigger().className).toContain("w-full");

  await user.click(trigger());

  expect(await screen.findByRole("dialog", { name: "Ada Lovelace" })).toBeTruthy();
});

test.each([
  { props: { administration: true }, link: "nav.administration", href: "/administration" },
  { props: {}, link: "nav.settings", href: "/settings" },
])("following $link closes the panel", async ({ props, link, href }) => {
  const user = userEvent.setup();
  render(<UserMenu name="Ada Lovelace" email="ada@example.com" {...props} />);

  await user.click(trigger());
  const item = await screen.findByRole("link", { name: link });
  expect(item.getAttribute("href")).toBe(href);
  await user.click(item);

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("Escape closes the panel and returns focus to the avatar", async () => {
  const user = userEvent.setup();
  render(<UserMenu name="Ada Lovelace" email="ada@example.com" administration />);

  await user.click(trigger());
  await waitFor(() => expect(screen.getByRole("link", { name: "nav.settings" })).toBe(document.activeElement));
  await user.keyboard("{Escape}");

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(trigger());
});

test("the panel ends with the Privacy and Terms links, which close it", async () => {
  const user = userEvent.setup();
  render(<UserMenu name="Ada Lovelace" email="ada@example.com" />);

  await user.click(trigger());
  expect((await screen.findByRole("link", { name: "legal.footer.privacy" })).getAttribute("href")).toBe("/privacy");
  await user.click(screen.getByRole("link", { name: "legal.footer.terms" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("Sign out unsubscribes this device and signs out with its endpoint", async () => {
  const user = userEvent.setup();
  render(<UserMenu name="" email="ada@example.com" />);

  await user.click(trigger());
  await user.click(await screen.findByRole("button", { name: "nav.signOut" }));

  await waitFor(() => expect(mocks.signOut).toHaveBeenCalledExactlyOnceWith("https://push.example/endpoint"));
});

test("Sign out that gets no answer (offline) says it wasn't done, and keeps the menu", async () => {
  const user = userEvent.setup();
  mocks.signOut.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  render(<UserMenu name="Ada Lovelace" email="ada@example.com" />);

  await user.click(trigger());
  await user.click(await screen.findByRole("button", { name: "nav.signOut" }));

  expect((await screen.findByRole("alert")).textContent).toBe("errors.unsaved");
  expect(screen.getByRole("button", { name: "nav.signOut" })).toBeTruthy();
});

class RedirectBoundary extends Component<{ children: ReactNode }, { caught: boolean }> {
  state = { caught: false };
  static getDerivedStateFromError() {
    return { caught: true };
  }
  render() {
    return this.state.caught ? null : this.props.children;
  }
}

test("Sign out does not log a ui-sdk action failure when Next.js redirect rejects the action", async () => {
  const user = userEvent.setup();
  const redirectError = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" });
  mocks.signOut.mockRejectedValueOnce(redirectError);
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(
      <RedirectBoundary>
        <UserMenu name="Ada Lovelace" email="ada@example.com" />
      </RedirectBoundary>,
    );
    await user.click(trigger());
    await user.click(await screen.findByRole("button", { name: "nav.signOut" }));

    await waitFor(() => expect(mocks.signOut).toHaveBeenCalledOnce());
    const uiSdkLogs = [...errorSpy.mock.calls, ...warnSpy.mock.calls].filter((args) =>
      args.some((a) => String(a).includes("[ui-sdk]")),
    );
    expect(uiSdkLogs).toEqual([]);
  } finally {
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  }
});

test("Install app prompts the browser and closes the panel", async () => {
  const user = userEvent.setup();
  mocks.installMode = "prompt";
  render(<UserMenu name="Ada Lovelace" email="ada@example.com" />);

  await user.click(trigger());
  await user.click(await screen.findByRole("button", { name: "nav.installApp" }));

  expect(mocks.promptInstall).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("on iOS, Install app shows and hides the Share sheet steps instead", async () => {
  const user = userEvent.setup();
  mocks.installMode = "ios";
  render(<UserMenu name="Ada Lovelace" email="ada@example.com" />);

  await user.click(trigger());
  const install = await screen.findByRole("button", { name: "nav.installApp" });
  expect(install.getAttribute("aria-expanded")).toBe("false");
  await user.click(install);

  expect(install.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText("nav.installHintIos").id).toBe(install.getAttribute("aria-controls"));
  expect(mocks.promptInstall).not.toHaveBeenCalled();
  await user.click(install);
  expect(screen.queryByText("nav.installHintIos")).toBeNull();
});

test("an install reminder opens the panel on its own, without taking focus", async () => {
  mocks.installMode = "prompt";
  render(
    <>
      <input aria-label="search" />
      <UserMenu name="Ada Lovelace" email="ada@example.com" />
    </>,
  );
  const field = screen.getByRole("textbox", { name: "search" });
  field.focus();

  act(() => mocks.reminders.get("install")!());

  await screen.findByText("nav.installReminder");
  expect(screen.getByRole("dialog", { name: "Ada Lovelace" })).toBeTruthy();
  expect(document.activeElement).toBe(field);
});

test("the theme segments are named and set the theme", async () => {
  const user = userEvent.setup();
  render(<UserMenu name="Ada Lovelace" email="ada@example.com" />);

  await user.click(trigger());
  const radios = await screen.findAllByRole("radio");
  expect(radios.map((r) => [r.getAttribute("aria-label"), r.getAttribute("aria-checked")])).toEqual([
    ["theme.light", "false"],
    ["theme.dark", "false"],
    ["theme.system", "true"],
  ]);
  await user.click(screen.getByRole("radio", { name: "theme.dark" }));

  expect(mocks.setTheme).toHaveBeenCalledExactlyOnceWith("dark");
  expect(screen.getByRole("dialog")).toBeTruthy();
});

test("isSystemAdmin shows the System admin badge and omits Administration", async () => {
  const user = userEvent.setup();
  render(<UserMenu name="Sys Operator" email="sys@example.com" isSystemAdmin />);

  await user.click(trigger());
  expect(await screen.findByText("roles.system_admin")).toBeTruthy();
  expect(screen.getByRole("link", { name: "nav.settings" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "nav.administration" })).toBeNull();
});

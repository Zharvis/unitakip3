import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { NotificationSettingsView } from "@/components/notification-settings-view";

const mocks = vi.hoisted(() => ({
  toggle: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  check: vi.fn(),
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  current: vi.fn(),
  permission: vi.fn(),
}));

vi.mock("next/link", () => ({ default: (props: React.ComponentProps<"a">) => <a {...props} /> }));
vi.mock("@/lib/i18n/client", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("@/lib/install-prompt", () => ({ useInstallMode: () => "none" }));
vi.mock("@/lib/push-client", () => ({
  getCurrentPushSubscription: mocks.current,
  getNotificationPermission: mocks.permission,
  isPushSupported: () => true,
  subscribeCurrentDevice: mocks.subscribe,
  unsubscribeCurrentDevice: mocks.unsubscribe,
}));
vi.mock("@/app/[lang]/inbox-actions", () => ({
  checkSubscriptionAction: mocks.check,
  deleteSubscriptionAction: mocks.remove,
  saveSubscriptionAction: mocks.save,
  togglePreferenceAction: mocks.toggle,
}));

const groups = [
  {
    id: "attendance",
    label: "Attendance",
    kinds: [
      { module: "attendance", kind: "opened", label: "Roll call opened", description: "d", pushEnabled: true, defaultPushEnabled: true },
      { module: "attendance", kind: "closed", label: "Roll call closed", description: "d", pushEnabled: false, defaultPushEnabled: true },
    ],
  },
];

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.toggle.mockResolvedValue(undefined);
  mocks.current.mockResolvedValue(null);
  mocks.permission.mockReturnValue("default");
});

const view = (vapidPublicKey: string | null = null) =>
  render(<NotificationSettingsView vapidPublicKey={vapidPublicKey} groups={groups} />);

test("every kind is a named switch showing its saved state", () => {
  view();

  expect(screen.getAllByRole("switch").map((s) => [s.getAttribute("aria-label"), s.getAttribute("aria-checked")])).toEqual([
    ["Roll call opened", "true"],
    ["Roll call closed", "false"],
  ]);
});

test.each([
  { name: "Roll call opened", kind: "opened", next: false },
  { name: "Roll call closed", kind: "closed", next: true },
])("Space on $name saves pushEnabled=$next and flips the switch", async ({ name, kind, next }) => {
  const user = userEvent.setup();
  view();
  const toggle = screen.getByRole("switch", { name });

  toggle.focus();
  await user.keyboard(" ");

  expect(mocks.toggle).toHaveBeenCalledExactlyOnceWith({ module: "attendance", kind, pushEnabled: next });
  await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe(String(next)));
  await waitFor(() => expect(toggle.hasAttribute("data-disabled")).toBe(false));
});

test("a switch is disabled while its change saves", async () => {
  const user = userEvent.setup();
  let finish = () => {};
  mocks.toggle.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
  view();
  const toggle = screen.getByRole("switch", { name: "Roll call opened" });

  await user.click(toggle);
  expect(toggle.hasAttribute("data-disabled")).toBe(true);
  expect(screen.getByRole("switch", { name: "Roll call closed" }).hasAttribute("data-disabled")).toBe(false);

  finish();
  await waitFor(() => expect(toggle.hasAttribute("data-disabled")).toBe(false));
});

test("a failed save puts the switch back and shows the error", async () => {
  const user = userEvent.setup();
  mocks.toggle.mockResolvedValue({ error: { key: "errors.forbidden" } });
  view();
  const toggle = screen.getByRole("switch", { name: "Roll call opened" });

  await user.click(toggle);

  await screen.findByText("errors.forbidden");
  expect(toggle.getAttribute("aria-checked")).toBe("true");
});

test("Enable push subscribes this device and saves it; Disable removes it again", async () => {
  const user = userEvent.setup();
  mocks.subscribe.mockResolvedValue({ status: "subscribed", subscription: { endpoint: "e", keys: {} } });
  mocks.save.mockResolvedValue(undefined);
  mocks.unsubscribe.mockResolvedValue("e");
  mocks.remove.mockResolvedValue(undefined);
  view("vapid-key");

  await user.click(await screen.findByRole("button", { name: "inbox.settings.enablePush" }));
  expect(mocks.subscribe).toHaveBeenCalledExactlyOnceWith("vapid-key");
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith({ endpoint: "e", keys: {}, locale: "en" });

  await user.click(await screen.findByRole("button", { name: "inbox.settings.disablePush" }));
  expect(mocks.remove).toHaveBeenCalledExactlyOnceWith("e");
  await screen.findByRole("button", { name: "inbox.settings.enablePush" });
});

test("notifications blocked in the browser are a warning to act on, not an error", async () => {
  mocks.permission.mockReturnValue("denied");
  view("vapid-key");

  const notice = await screen.findByText("inbox.settings.permissionDenied");
  expect(notice.getAttribute("role")).toBe("status");
  expect(notice.className).toContain("text-warn");
});

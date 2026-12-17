import { render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { OnboardingDialog } from "@/components/onboarding-dialog";

const finish = vi.hoisted(() => vi.fn(async () => null));

vi.mock("@/app/[lang]/onboarding-actions", () => ({ finishOnboardingAction: finish }));
vi.mock("@/components/language-switcher", () => ({ LanguageSwitcher: () => <span>languages</span> }));
vi.mock("@/lib/device", () => ({ BREAKPOINT: { md: "md", xl: "xl" }, matchesMedia: () => false }));
vi.mock("@/lib/i18n/client", () => ({
  useI18n: () => ({
    t: (key: string, values?: { step?: number; count?: number; name?: string }) =>
      values?.step ? `${values.step}/${values.count}` : values?.name ? `${key}:${values.name}` : key,
  }),
}));

// A phone's tour for a Student: the nav, the bell and the account, each on screen.
beforeEach(() => {
  finish.mockClear();
  for (const target of ["nav-phone", "bell", "account"]) {
    const el = document.createElement("div");
    el.dataset.tour = target;
    el.getBoundingClientRect = () => new DOMRect(10, 10, 40, 40);
    document.body.append(el);
  }
});
afterEach(() => document.querySelectorAll("[data-tour]").forEach((el) => el.remove()));

test("the tour greets the user, then walks through the stops on screen and finishes for good", async () => {
  const user = userEvent.setup();
  render(<OnboardingDialog shell="student" name="Ada" />);
  const stops = document.querySelectorAll("[data-tour]").length;

  const dialog = await screen.findByRole("dialog", { name: "onboarding.welcome.title:Ada" });
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("onboarding.welcome.title:Ada");
  expect(screen.getByText("languages")).toBeTruthy();
  const start = screen.getByRole("button", { name: "onboarding.start" });
  await waitFor(() => expect(document.activeElement).toBe(start));

  await user.keyboard("{Enter}");
  const titles: (string | null)[] = [];
  for (let step = 2; step <= stops + 1; step++) {
    expect(screen.getByText(`${step}/${stops + 1}`)).toBeTruthy();
    const title = screen.getByRole("heading", { level: 1 }).textContent;
    expect(screen.getByRole("dialog", { name: title ?? "" })).toBe(dialog);
    titles.push(title);
    if (step <= stops) await user.click(screen.getByRole("button", { name: "onboarding.next" }));
  }
  expect(new Set(titles).size).toBe(stops);
  expect(screen.queryByText("languages")).toBeNull();
  expect(finish).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "onboarding.finish" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(finish).toHaveBeenCalledTimes(1);
});

test.each<[string, (user: UserEvent) => Promise<void>]>([
  ["Skip", (user) => user.click(screen.getByRole("button", { name: "onboarding.skip" }))],
  ["Escape", (user) => user.keyboard("{Escape}")],
])("%s ends the tour for good", async (_, leave) => {
  const user = userEvent.setup();
  render(<OnboardingDialog shell="student" name="Ada" />);
  await screen.findByRole("dialog");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "onboarding.start" })));

  await leave(user);

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(finish).toHaveBeenCalledTimes(1);
});

test("a press beside the card doesn't skip the tour", async () => {
  const user = userEvent.setup();
  render(<OnboardingDialog shell="student" name="Ada" />);
  await screen.findByRole("dialog");

  await user.click(document.body);

  expect(screen.getByRole("dialog")).toBeTruthy();
  expect(finish).not.toHaveBeenCalled();
});

test("once dismissed for a user, remounting the dialog does not show it again", async () => {
  const user = userEvent.setup();
  const { unmount } = render(<OnboardingDialog shell="student" name="Ada" userId="user-dismissed-once" />);
  await screen.findByRole("dialog");

  await user.click(screen.getByRole("button", { name: "onboarding.skip" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  unmount();

  render(<OnboardingDialog shell="student" name="Ada" userId="user-dismissed-once" />);
  expect(screen.queryByRole("dialog")).toBeNull();
});

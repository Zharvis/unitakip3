import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { PageError } from "@/components/page-error";
import type { I18n } from "@/lib/i18n/core";
import { loadI18nForLocale } from "@/lib/i18n/load";

const current = vi.hoisted(() => ({ i18n: null as I18n | null }));

vi.mock("next/link", () => ({ default: (props: React.ComponentProps<"a">) => <a {...props} /> }));
vi.mock("@/lib/i18n/client", () => ({ useI18n: () => current.i18n }));

/** What Next.js passes an error boundary for a Server Component error in production. */
function serverError(digest: string) {
  return Object.assign(new Error("relation \"students\" does not exist: secret detail"), { digest });
}

beforeEach(async () => {
  current.i18n = await loadI18nForLocale("en");
});

test.each([
  { locale: "en", title: "This page couldn't be loaded", retry: "Try again", home: "Go to the start page", reference: "give an admin this reference: 1234567" },
  { locale: "de", title: "Diese Seite konnte nicht geladen werden", retry: "Erneut versuchen", home: "Zur Startseite", reference: "gib einem Admin diese Kennung: 1234567" },
  { locale: "tr", title: "Bu sayfa yüklenemedi", retry: "Tekrar dene", home: "Başlangıç sayfasına git", reference: "bir yöneticiye şu kodu iletin: 1234567" },
])("speaks $locale, with the digest as the reference and never the error's own message", async ({ locale, ...text }) => {
  current.i18n = await loadI18nForLocale(locale);
  render(<PageError error={serverError("1234567")} retry={() => {}} />);

  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: text.title }));
  expect(screen.getByRole("button", { name: text.retry })).toBeTruthy();
  expect(screen.getByRole("link", { name: text.home }).getAttribute("href")).toBe("/");
  expect(screen.getByText(text.reference, { exact: false })).toBeTruthy();
  expect(document.body.textContent).not.toContain("secret detail");
});

test("an error thrown in the browser has no digest: no reference line, and its message stays hidden", () => {
  render(<PageError error={new TypeError("Cannot read properties of undefined (reading 'name')")} retry={() => {}} />);

  expect(screen.queryByText("give an admin this reference", { exact: false })).toBeNull();
  expect(document.body.textContent).not.toContain("Cannot read properties");
});

test("Try again calls retry", async () => {
  const retry = vi.fn();
  render(<PageError error={serverError("1")} retry={retry} />);

  await userEvent.click(screen.getByRole("button", { name: "Try again" }));

  expect(retry).toHaveBeenCalledOnce();
});

test("standalone brings its own main landmark; inside a shell it uses the shell's", () => {
  const { unmount } = render(<PageError error={serverError("1")} retry={() => {}} standalone />);
  expect(screen.getByRole("main")).toBeTruthy();
  unmount();

  render(<PageError error={serverError("1")} retry={() => {}} />);
  expect(screen.queryByRole("main")).toBeNull();
});

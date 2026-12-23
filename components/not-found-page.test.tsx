import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { NotFoundPage } from "@/components/not-found-page";
import type { I18n } from "@/lib/i18n/core";
import { loadI18nForLocale } from "@/lib/i18n/load";

const current = vi.hoisted(() => ({ i18n: null as I18n | null }));

vi.mock("next/link", () => ({ default: (props: React.ComponentProps<"a">) => <a {...props} /> }));
vi.mock("@/lib/i18n/server", () => ({ getI18n: async () => current.i18n }));

test.each([
  { locale: "en", title: "Page not found", body: "This page doesn't exist", home: "Go to the start page" },
  { locale: "de", title: "Seite nicht gefunden", body: "Diese Seite gibt es nicht", home: "Zur Startseite" },
  { locale: "tr", title: "Sayfa bulunamadı", body: "Bu sayfa yok", home: "Başlangıç sayfasına git" },
])("speaks $locale and links to the page the viewer starts on", async ({ locale, title, body, home }) => {
  current.i18n = await loadI18nForLocale(locale);
  render(await NotFoundPage({}));

  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: title }));
  expect(screen.getByText(body, { exact: false })).toBeTruthy();
  expect(screen.getByRole("link", { name: home }).getAttribute("href")).toBe("/");
});

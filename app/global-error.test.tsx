import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { discoverLocales, discoverPageErrorMessages } from "@/lib/i18n/discover";

vi.mock("next/font/google", () => ({ Nunito_Sans: () => ({ variable: "font-nunito-sans" }) }));

/** What Next.js passes an error boundary for a Server Component error in production. */
const error = Object.assign(new Error("root layout exploded: secret detail"), { digest: "987654" });

// next.config.ts inlines both at build time; config.ts reads the registry when it loads.
async function loadGlobalError() {
  vi.stubEnv("I18N_REGISTRY", JSON.stringify(discoverLocales()));
  vi.stubEnv("PAGE_ERROR_MESSAGES", JSON.stringify(discoverPageErrorMessages()));
  vi.resetModules();
  return (await import("@/app/global-error")).default;
}

function browser({ cookie, languages }: { cookie?: string; languages: string[] }) {
  document.cookie = cookie ? `locale=${cookie}; path=/` : "locale=; max-age=0; path=/";
  vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
}

beforeEach(() => browser({ languages: [] }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test.each([
  { name: "the locale cookie", cookie: "de", languages: ["en-US"], lang: "de", title: "Diese Seite konnte nicht geladen werden", retry: "Erneut versuchen" },
  { name: "the browser's languages without a cookie", cookie: undefined, languages: ["en-GB", "de"], lang: "en", title: "This page couldn't be loaded", retry: "Try again" },
  { name: "the default locale when nothing matches", cookie: undefined, languages: ["fr"], lang: "tr", title: "Bu sayfa yüklenemedi", retry: "Tekrar dene" },
])("in the browser it speaks the locale the proxy picks: $name", async ({ cookie, languages, lang, title, retry }) => {
  browser({ cookie, languages });
  const GlobalError = await loadGlobalError();
  render(<GlobalError error={error} retry={() => {}} />);

  expect(document.documentElement.lang).toBe(lang);
  expect(screen.getByRole("heading", { level: 1, name: title })).toBeTruthy();
  expect(screen.getByRole("button", { name: retry })).toBeTruthy();
  expect(screen.getByText("987654", { exact: false })).toBeTruthy();
  expect(document.body.textContent).not.toContain("secret detail");
});

test("on the server, where no browser locale is known, it speaks the default locale", async () => {
  const GlobalError = await loadGlobalError();
  const html = renderToString(<GlobalError error={error} retry={() => {}} />);

  expect(html).toContain('<html lang="tr" dir="ltr"');
  expect(html).toContain("Bu sayfa yüklenemedi");
  expect(html).not.toContain("secret detail");
});

test("Try again calls retry, and the start page is a full page load of /", async () => {
  const retry = vi.fn();
  browser({ cookie: "en", languages: [] });
  const GlobalError = await loadGlobalError();
  render(<GlobalError error={error} retry={retry} />);

  await userEvent.click(screen.getByRole("button", { name: "Try again" }));

  expect(retry).toHaveBeenCalledOnce();
  expect(screen.getByRole("link", { name: "Go to the start page" }).getAttribute("href")).toBe("/");
});

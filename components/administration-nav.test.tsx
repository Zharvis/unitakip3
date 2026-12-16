import { render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { AdministrationNav } from "@/components/administration-nav";

vi.mock("next/link", () => ({
  default: ({ href, ...props }: React.ComponentProps<"a">) => <a href={href} {...props} />,
}));
vi.mock("@/lib/i18n/client", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
  useAppPath: () => "/administration/general",
}));

test("Administration's row links its categories, then the Roster's Students, Groups and Clubs", () => {
  render(
    <AdministrationNav
      categories={[
        { id: "general", label: "settings.general" },
        { id: "schedules", label: "nav.schedules" },
      ]}
    />,
  );
  const row = screen.getByRole("navigation", { name: "administration.categories" });

  expect(within(row).getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
    ["settings.general", "/administration/general"],
    ["nav.schedules", "/administration/schedules"],
    ["nav.students", "/students"],
    ["nav.groups", "/groups"],
    ["nav.clubs", "/clubs"],
  ]);
  expect(within(row).getByRole("link", { current: "page" }).textContent).toBe("settings.general");
});

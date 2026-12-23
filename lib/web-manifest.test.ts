import { describe, expect, it } from "vitest";
import { APP_NAME } from "@/lib/app-name";
import { loadI18nForLocale } from "@/lib/i18n/load";
import type { InstallShortcut } from "@/lib/module-manifest";
import { THEME_COLOR, webManifest } from "@/lib/web-manifest";

describe("webManifest", () => {
  it.each(["tr", "en"])("is in %s", async (code) => {
    const i18n = await loadI18nForLocale(code);
    expect(webManifest(i18n, [])).toMatchObject({
      id: "/",
      name: APP_NAME,
      short_name: APP_NAME,
      lang: code,
      description: i18n.t("meta.description"),
      theme_color: THEME_COLOR.light,
    });
  });

  it("offers only the shortcuts every shell can open, since every installer gets the same manifest", async () => {
    const i18n = await loadI18nForLocale("en");
    const shortcuts: InstallShortcut[] = [
      { href: "/board", label: "nav.board", shell: "staff" },
      { href: "/settings", label: "nav.settings", shell: ["staff", "student", "guest"] },
      { href: "/inbox", label: "inbox.title", shell: ["staff", "student"] },
      { href: "/me/week", label: "nav.myWeek", shell: "student" },
    ];
    expect(webManifest(i18n, shortcuts).shortcuts?.map((s) => [s.name, s.url])).toEqual([
      [i18n.t("nav.settings"), "/settings"],
    ]);
  });

  it("leaves shortcuts out when no link is shared", async () => {
    const i18n = await loadI18nForLocale("en");
    expect(webManifest(i18n, [{ href: "/board", label: "nav.board", shell: "staff" }])).not.toHaveProperty("shortcuts");
  });
});

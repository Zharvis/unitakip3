import { describe, expect, it } from "vitest";
import { APP_NAME } from "@/lib/app-name";
import { loadI18nForLocale } from "@/lib/i18n/load";
import { THEME_COLOR, webManifest } from "@/lib/web-manifest";

describe("webManifest", () => {
  it.each([
    ["tr", "Canlı pano", "Yeni yoklama"],
    ["en", "Live board", "New roll call"],
  ])("is in %s, with the board and a new Roll call as shortcuts", async (code, board, rollCall) => {
    const i18n = await loadI18nForLocale(code);
    const manifest = webManifest(i18n);
    expect(manifest).toMatchObject({
      id: "/",
      name: APP_NAME,
      short_name: APP_NAME,
      lang: code,
      description: i18n.t("meta.description"),
      theme_color: THEME_COLOR.light,
    });
    expect(manifest.shortcuts?.map((s) => [s.name, s.url])).toEqual([
      [board, "/board"],
      [rollCall, "/attendance/new"],
    ]);
  });
});

import type { MetadataRoute } from "next";
import { APP_NAME } from "@/lib/app-name";
import type { I18n } from "@/lib/i18n/core";

/**
 * The browser's bar colour per colour scheme: pine in light, the dark page canvas in dark. The
 * manifest takes one (the light one); the root layout's viewport sets both by media query.
 */
export const THEME_COLOR = { light: "#366951", dark: "#171717" } as const;
const BACKGROUND_COLOR = "#f8f8f8";
const ICON = "/web-app-manifest-192x192.png";

/** Where a locale's manifest is served (app/manifest/[lang]/route.ts). */
export const manifestHref = (locale: string) => `/manifest/${locale}`;

/**
 * The installed app's manifest in one language. Every language shares one `id`, so switching
 * language never installs a second app. The shortcuts are staff pages; the board's and a new
 * Roll call's (which a Roll call taker also reaches at that URL).
 */
export function webManifest({ locale, settings, t }: Pick<I18n, "locale" | "settings" | "t">): MetadataRoute.Manifest {
  const icons = [192, 512].flatMap((size) =>
    (["any", "maskable"] as const).map((purpose) => ({
      src: `/web-app-manifest-${size}x${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png",
      purpose,
    })),
  );
  return {
    id: "/",
    name: APP_NAME,
    short_name: APP_NAME,
    description: t("meta.description"),
    lang: locale,
    dir: settings.dir,
    start_url: "/",
    scope: "/",
    display: "standalone",
    theme_color: THEME_COLOR.light,
    background_color: BACKGROUND_COLOR,
    icons,
    shortcuts: [
      { name: t("nav.board"), url: "/board", icons: [{ src: ICON, sizes: "192x192", type: "image/png" }] },
      { name: t("attendance.start.title"), url: "/attendance/new", icons: [{ src: ICON, sizes: "192x192", type: "image/png" }] },
    ],
  };
}

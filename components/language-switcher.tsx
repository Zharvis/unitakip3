"use client";

import { Languages } from "lucide-react";
import { LOCALE_COOKIE, localeOptions } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/client";

/**
 * Language picker: a compact ghost pill showing the language code. The native <select> sits
 * invisibly on top, so the menu itself still lists full language names. Stores the choice in a
 * cookie (read by the proxy) and reloads the page.
 */
export function LanguageSwitcher() {
  const { locale, t } = useI18n();
  if (localeOptions.length < 2) return null;

  return (
    <label className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1.5 text-sm font-semibold text-mute transition-colors focus-within:outline-2 focus-within:outline-pine hover:bg-sunken hover:text-ink">
      <Languages className="size-4" aria-hidden />
      <span aria-hidden>{locale.split("-")[0].toUpperCase()}</span>
      <select
        value={locale}
        aria-label={t("common.language")}
        onChange={(e) => {
          document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(e.target.value)}; path=/; max-age=31536000; samesite=lax`;
          // A different locale is a different root layout, so load the page fresh.
          window.location.reload();
        }}
        className="absolute inset-0 cursor-pointer appearance-none opacity-0"
      >
        {localeOptions.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.name}
          </option>
        ))}
      </select>
    </label>
  );
}

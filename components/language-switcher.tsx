"use client";

import { Languages } from "lucide-react";
import { LOCALE_COOKIE, localeOptions } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/client";
import { input } from "@/components/ui";

/** Language picker. Stores the choice in a cookie (read by the proxy) and reloads the page. */
export function LanguageSwitcher() {
  const { locale, t } = useI18n();
  if (localeOptions.length < 2) return null;

  return (
    <label className="inline-flex items-center gap-1.5 text-slate-500">
      <Languages className="size-4" aria-hidden />
      <span className="sr-only">{t("common.language")}</span>
      <select
        value={locale}
        onChange={(e) => {
          document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(e.target.value)}; path=/; max-age=31536000; samesite=lax`;
          // A different locale is a different root layout, so load the page fresh.
          window.location.reload();
        }}
        className={`${input} py-1`}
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

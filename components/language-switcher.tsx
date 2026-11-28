"use client";

import { Languages } from "lucide-react";
import { LOCALE_COOKIE, localeOptions } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/client";
import { getCurrentPushSubscription } from "@/lib/push-client";
import { syncPushLocaleAction } from "@/app/[lang]/inbox-actions";

/**
 * Language picker: by default a compact ghost pill showing the language code. The native <select> sits
 * invisibly on top, so the menu itself still lists full language names. Stores the choice in a
 * cookie (read by the proxy) and reloads the page.
 */
export function LanguageSwitcher({ variant = "pill" }: { variant?: "pill" | "row" }) {
  const { locale, t } = useI18n();
  if (localeOptions.length < 2) return null;

  const select = (
    <select
      value={locale}
      aria-label={t("common.language")}
      onChange={async (e) => {
        const nextLocale = e.target.value;
        document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(nextLocale)}; path=/; max-age=31536000; samesite=lax`;
        try {
          const sub = await getCurrentPushSubscription();
          if (sub?.endpoint) {
            await syncPushLocaleAction(sub.endpoint, nextLocale);
          }
        } catch {
          // Best-effort sync; shell mount also syncs after reload.
        }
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
  );

  // A full-width menu row (the account menu): label on the start, current language on the end.
  if (variant === "row") {
    return (
      <label className="relative flex w-full cursor-pointer items-center gap-2.5 rounded-[0.625rem] px-2.5 py-2 text-sm font-semibold text-ink transition-colors focus-within:outline-2 focus-within:outline-pine hover:bg-sunken">
        <Languages className="size-4 shrink-0 text-mute" aria-hidden />
        {t("common.language")}
        <span aria-hidden className="ms-auto truncate font-normal text-mute">
          {localeOptions.find((l) => l.code === locale)?.name}
        </span>
        {select}
      </label>
    );
  }

  return (
    <label className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1.5 text-sm font-semibold text-mute transition-colors focus-within:outline-2 focus-within:outline-pine hover:bg-sunken hover:text-ink">
      <Languages className="size-4" aria-hidden />
      <span aria-hidden>{locale.split("-")[0].toUpperCase()}</span>
      {select}
    </label>
  );
}

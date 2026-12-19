"use client";

import { Languages } from "lucide-react";
import { callAction } from "@/lib/call-action";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { LOCALE_COOKIE, localeOptions } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/client";
import { getCurrentPushSubscription } from "@/lib/push-client";
import { syncPushLocaleAction } from "@/app/[lang]/inbox-actions";

const rowTrigger =
  "relative flex w-full cursor-pointer items-center gap-2.5 rounded-[0.625rem] px-2.5 py-2 text-start text-sm font-semibold text-ink transition-colors hover:bg-sunken data-open:bg-sunken";
const pillTrigger =
  "relative inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1.5 text-sm font-semibold text-mute transition-colors hover:bg-sunken hover:text-ink data-open:bg-sunken data-open:text-ink";

/**
 * Language picker: by default a compact ghost pill showing the language code; its list has the
 * full language names. Stores the choice in a cookie (read by the proxy) and reloads the page.
 */
export function LanguageSwitcher({ variant = "pill" }: { variant?: "pill" | "row" }) {
  const { locale, t } = useI18n();
  if (localeOptions.length < 2) return null;

  const onValueChange = async (nextLocale: string | null) => {
    if (!nextLocale || nextLocale === locale) return;
    document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(nextLocale)}; path=/; max-age=31536000; samesite=lax`;
    try {
      const sub = await getCurrentPushSubscription();
      if (sub?.endpoint) {
        await callAction(() => syncPushLocaleAction(sub.endpoint, nextLocale));
      }
    } catch {
      // Best-effort sync; shell mount also syncs after reload.
    }
    // A different locale is a different root layout, so load the page fresh.
    window.location.reload();
  };

  return (
    <Select value={locale} onValueChange={(next) => void onValueChange(next)}>
      <SelectTrigger unstyled aria-label={t("common.language")} className={variant === "row" ? rowTrigger : pillTrigger}>
        {variant === "row" ? (
          // A full-width menu row (the account menu): label on the start, current language on the end.
          <>
            <Languages className="size-4 shrink-0 text-mute" aria-hidden />
            {t("common.language")}
            <span className="ms-auto truncate font-normal text-mute">
              {localeOptions.find((l) => l.code === locale)?.name}
            </span>
          </>
        ) : (
          <>
            <Languages className="size-4" aria-hidden />
            <span>{locale.split("-")[0].toUpperCase()}</span>
          </>
        )}
      </SelectTrigger>
      <SelectContent align={variant === "row" ? "end" : "start"} className="min-w-40">
        {localeOptions.map((l) => (
          <SelectItem key={l.code} value={l.code} lang={l.code}>
            {l.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

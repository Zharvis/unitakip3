"use client";

import { useId, useLayoutEffect } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { THEME_CHOICES, applyTheme, setTheme, useThemeChoice, type ThemeChoice } from "@/lib/theme";

const ICONS: Record<ThemeChoice, typeof Sun> = { light: Sun, dark: Moon, system: Monitor };

/**
 * Light / dark / system as three icon segments. Native radios underneath, so arrow keys move
 * between them and screen readers announce a group of three.
 */
export function ThemePicker({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  const choice = useThemeChoice();
  const name = useId();

  return (
    <div
      role="radiogroup"
      aria-label={t("theme.label")}
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full bg-sunken p-0.5 ${className}`}
    >
      {THEME_CHOICES.map((c) => {
        const Icon = ICONS[c];
        return (
          <label
            key={c}
            title={t(`theme.${c}`)}
            className="relative grid size-7 cursor-pointer place-items-center rounded-full text-mute transition-[background-color,color,box-shadow] hover:text-ink has-checked:bg-surface has-checked:text-ink has-checked:shadow-[var(--shadow-card)] has-focus-visible:outline-2 has-focus-visible:outline-pine"
          >
            <input
              type="radio"
              name={name}
              value={c}
              checked={choice === c}
              onChange={() => setTheme(c)}
              aria-label={t(`theme.${c}`)}
              className="absolute inset-0 cursor-pointer appearance-none rounded-full opacity-0 focus-visible:outline-none"
            />
            <Icon aria-hidden className="size-4" />
          </label>
        );
      })}
    </div>
  );
}

/**
 * Re-applies the theme after hydration. The inline script in <head> sets it before paint, but
 * React's dev Strict Mode remount resets <html> attributes; in production this is a no-op.
 */
export function ThemeSync() {
  useLayoutEffect(applyTheme, []);
  return null;
}

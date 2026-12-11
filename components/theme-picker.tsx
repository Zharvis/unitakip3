"use client";

import { useLayoutEffect } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { useI18n } from "@/lib/i18n/client";
import { THEME_CHOICES, applyTheme, setTheme, useThemeChoice, type ThemeChoice } from "@/lib/theme";

const ICONS: Record<ThemeChoice, typeof Sun> = { light: Sun, dark: Moon, system: Monitor };

/** Light / dark / system as three icon segments: one radio group, arrow keys move between them. */
export function ThemePicker({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  const choice = useThemeChoice();

  return (
    <SegmentedControl
      aria-label={t("theme.label")}
      value={choice}
      onValueChange={(next) => {
        if (next) setTheme(next as ThemeChoice);
      }}
      className={className}
    >
      {THEME_CHOICES.map((c) => {
        const Icon = ICONS[c];
        return (
          <SegmentedControlItem key={c} value={c} title={t(`theme.${c}`)} aria-label={t(`theme.${c}`)}>
            <Icon aria-hidden className="size-4" />
          </SegmentedControlItem>
        );
      })}
    </SegmentedControl>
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

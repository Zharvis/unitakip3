"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { DateInput } from "@/components/date-time-inputs";
import { input } from "@/components/ui";
import { Button } from "@/components/ui/button";

/**
 * Optional facility-local (`Europe/Berlin`) "Show until" calendar date field for Announcement
 * compose and edit dialogs. Uses `<DateInput>` (locale-formatted) and submits ISO `"YYYY-MM-DD"`
 * or `""` under `show_until`, with a one-click clear button when a date is set.
 */
export function AnnouncementShowUntilField({ defaultValue = "" }: { defaultValue?: string }) {
  const { t } = useI18n();
  const [resetSeq, setResetSeq] = useState(0);
  const [hasValue, setHasValue] = useState(defaultValue !== "");

  const fieldDefault = resetSeq === 0 ? defaultValue : "";

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-bold text-mute">{t("announcements.showUntilLabel")}</span>
      <div className="flex flex-wrap items-center gap-2">
        <DateInput
          key={resetSeq}
          name="show_until"
          defaultValue={fieldDefault}
          onValue={(iso) => setHasValue(iso !== "")}
          aria-label={t("announcements.showUntilLabel")}
          className={input}
        />
        {hasValue && (
          <Button
            variant="ghost"
            onClick={() => {
              setResetSeq((n) => n + 1);
              setHasValue(false);
            }}
          >
            <X aria-hidden />
            {t("announcements.clearShowUntil")}
          </Button>
        )}
      </div>
      <p className="text-xs text-faint">{t("announcements.showUntilHint")}</p>
    </div>
  );
}

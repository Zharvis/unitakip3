"use client";

import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import type { DutyType } from "@/modules/duties/duty-types-validation";

/** Dismissible banner shown above the Round Matrix while a Duty type is cross-highlighted. */
export function HighlightBanner({
  duty,
  onClear,
}: {
  duty: Pick<DutyType, "code" | "name">;
  onClear: () => void;
}) {
  const { t } = useI18n();

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-pine-soft px-3.5 py-2 text-xs font-semibold text-pine print:hidden">
      <span>
        {t("duties.matrix.highlightedBanner", {
          code: duty.code,
          name: duty.name,
        })}
      </span>
      <Button
        onClick={onClear}
        className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold text-pine hover:bg-pine-soft-hover"
      >
        <X className="size-3.5" aria-hidden />
        <span>{t("duties.matrix.clearHighlight")}</span>
      </Button>
    </div>
  );
}

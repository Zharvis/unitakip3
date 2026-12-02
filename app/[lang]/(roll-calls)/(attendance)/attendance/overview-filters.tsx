"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition, type FormEvent } from "react";
import { X } from "lucide-react";
import { parseId } from "@/lib/action";
import { useI18n } from "@/lib/i18n/client";
import { overviewHref, type OverviewFilter } from "@/modules/attendance/overview-filter";
import { DateInput } from "@/components/date-time-inputs";
import { btn, input, label } from "@/components/ui";

/**
 * The overview's title and date-range filters. Applying them goes to the URL (from page 1), which
 * the page reads, so a filtered view can be bookmarked or shared.
 */
export function OverviewFilters({
  filter,
  titles,
}: {
  filter: OverviewFilter;
  /** Every Roll call title, retired ones included, in list order. */
  titles: readonly { id: number; name: string; retiredAt: string | null }[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const filtered = filter.titleId !== null || filter.from !== null || filter.to !== null;

  const apply = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const day = (name: string) => String(form.get(name) ?? "") || null;
    const href = overviewHref({ titleId: parseId(form.get("title")), from: day("from"), to: day("to"), page: 1 });
    start(() => router.push(href));
  };

  return (
    // Remounted when the URL's filter changes (e.g. going back), so the fields show it.
    <form
      key={overviewHref({ ...filter, page: 1 })}
      onSubmit={apply}
      className="flex flex-wrap items-end gap-3"
      aria-busy={pending}
      aria-label={t("attendance.overview.filters")}
    >
      <label className={label}>
        {t("attendance.overview.titleFilter")}
        <select name="title" defaultValue={filter.titleId ?? ""} className={input}>
          <option value="">{t("attendance.overview.anyTitle")}</option>
          {titles.map((title) => (
            <option key={title.id} value={title.id}>
              {title.retiredAt === null ? title.name : t("attendance.overview.retiredTitle", { name: title.name })}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        {t("common.from")}
        <DateInput name="from" defaultValue={filter.from ?? ""} className={input} />
      </label>
      <label className={label}>
        {t("common.to")}
        <DateInput name="to" defaultValue={filter.to ?? ""} className={input} />
      </label>
      <button type="submit" className={btn.secondary} disabled={pending}>
        {t("attendance.overview.applyFilters")}
      </button>
      {filtered && (
        <Link href="/attendance" className={btn.ghost}>
          <X aria-hidden />
          {t("attendance.overview.clearFilters")}
        </Link>
      )}
    </form>
  );
}

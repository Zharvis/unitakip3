"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Pagination, PaginationItem, PaginationList, PaginationNext, PaginationPrevious } from "@/components/ui/pagination";
import { useI18n } from "@/lib/i18n/client";

// Newest-first feeds only know whether an older page exists, so the pager is two steps, not page numbers.
export function Pager({
  page,
  hasNext,
  newerHref,
  olderHref,
  newer,
  older,
}: {
  page: number;
  hasNext: boolean;
  newerHref: string;
  olderHref: string;
  newer: string;
  older: string;
}) {
  const { t } = useI18n();
  if (page <= 1 && !hasNext) return null;
  return (
    <Pagination
      aria-label={t("common.pagination")}
      page={page}
      pageCount={hasNext ? page + 1 : page}
      getHref={(to) => (to < page ? newerHref : olderHref)}
    >
      <PaginationList>
        <PaginationItem>
          {page > 1 && (
            <PaginationPrevious render={<Link href={newerHref} />}>
              <ArrowLeft aria-hidden className="rtl:rotate-180" />
              {newer}
            </PaginationPrevious>
          )}
        </PaginationItem>
        <PaginationItem>
          {hasNext && (
            <PaginationNext render={<Link href={olderHref} />}>
              {older}
              <ArrowRight aria-hidden className="rtl:rotate-180" />
            </PaginationNext>
          )}
        </PaginationItem>
      </PaginationList>
    </Pagination>
  );
}

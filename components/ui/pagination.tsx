import {
  Pagination,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationList as UiPaginationList,
  PaginationNext as UiPaginationNext,
  PaginationPrevious as UiPaginationPrevious,
  createPaginationController,
} from "@ui-sdk/react/pagination";
import { btn } from "@/components/ui";
import { cx } from "@/components/ui/cx";

export function PaginationList({ className, ...props }: React.ComponentProps<typeof UiPaginationList>) {
  return <UiPaginationList {...props} className={cx("flex list-none items-center justify-between gap-3 p-0", className)} />;
}

export function PaginationPrevious({ className, ...props }: React.ComponentProps<typeof UiPaginationPrevious>) {
  return <UiPaginationPrevious {...props} className={cx(btn.secondary, className)} />;
}

export function PaginationNext({ className, ...props }: React.ComponentProps<typeof UiPaginationNext>) {
  return <UiPaginationNext {...props} className={cx(btn.secondary, className)} />;
}

export { Pagination, PaginationEllipsis, PaginationItem, PaginationLink, createPaginationController };

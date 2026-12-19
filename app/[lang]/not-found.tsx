import { NotFoundPage } from "@/components/not-found-page";
import { pageTitle } from "@/lib/i18n/server";

export const generateMetadata = pageTitle("errors.page.notFoundTitle");

/** `notFound()` outside every shell, in the root layout. Unknown URLs go to (unmatched) instead. */
export default function RootNotFound() {
  return <NotFoundPage standalone />;
}

import { notFound } from "next/navigation";
import { pageTitle } from "@/lib/i18n/server";

export const generateMetadata = pageTitle("errors.page.notFoundTitle");

/** Any URL no other page matches: not found, shown by ../not-found.tsx inside the viewer's shell. */
export default function UnmatchedPage() {
  notFound();
}

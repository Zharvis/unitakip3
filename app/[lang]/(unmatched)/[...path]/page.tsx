import { notFound } from "next/navigation";

/** Any URL no other page matches: not found, shown by ../not-found.tsx inside the viewer's shell. */
export default function UnmatchedPage() {
  notFound();
}

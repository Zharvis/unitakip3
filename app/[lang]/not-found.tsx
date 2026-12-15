import { NotFoundPage } from "@/components/not-found-page";

/** `notFound()` outside every shell, in the root layout. Unknown URLs go to (unmatched) instead. */
export default function RootNotFound() {
  return <NotFoundPage standalone />;
}

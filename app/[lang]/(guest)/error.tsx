"use client";

import { PageError, type ErrorPageProps } from "@/components/page-error";

/** A page of this shell failed: the error shows in the shell's content area, the Navigation stays. */
export default function ShellError(props: ErrorPageProps) {
  return <PageError {...props} />;
}

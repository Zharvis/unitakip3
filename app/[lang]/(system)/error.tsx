"use client";

import { PageError, type ErrorPageProps } from "@/components/page-error";

/** A page of the System shell failed: the error shows in the shell's content area, Navigation stays. */
export default function SystemError(props: ErrorPageProps) {
  return <PageError {...props} />;
}

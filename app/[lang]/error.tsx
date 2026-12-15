"use client";

import { PageError, type ErrorPageProps } from "@/components/page-error";

/**
 * A failure no shell's own error.tsx catches: a public page (landing, sign-in, legal, waiting) or a
 * shell itself. Rendered in the root layout, in place of the shell.
 */
export default function RootError(props: ErrorPageProps) {
  return <PageError {...props} standalone />;
}

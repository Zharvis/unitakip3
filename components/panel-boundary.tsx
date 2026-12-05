"use client";

import { catchError } from "next/error";
import { Notice } from "@/components/ui";

/**
 * Shows `message` in place of a Panel that failed to render, so the rest of the page keeps working.
 * `notFound()` and `redirect()` pass through.
 */
export const PanelBoundary = catchError(({ message }: { message: string }) => <Notice>{message}</Notice>);

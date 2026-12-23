"use client";

import Link from "next/link";
import { House, RotateCw, TriangleAlert } from "lucide-react";
import { StatusPanel } from "@/components/status-panel";
import { btn } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import type { I18n } from "@/lib/i18n/core";

/** The props Next.js passes an `error.tsx` (and `global-error.tsx`). */
export type ErrorPageProps = { error: unknown; retry: () => void };

/**
 * The id Next.js gives an error thrown on the server, also written to the server log with the
 * real error, so an admin can find it there. The message itself never reaches the user.
 */
export function errorDigest(error: unknown): string | null {
  return typeof error === "object" && error !== null && "digest" in error && typeof error.digest === "string"
    ? error.digest
    : null;
}

/**
 * What every `error.tsx` renders: the page failed to load. Try again re-fetches and re-renders the
 * failed segment (`retry`); the other way on is the start page ("/", see NotFoundPage).
 */
export function PageError({ error, retry, standalone }: ErrorPageProps & { standalone?: boolean }) {
  const i18n = useI18n();
  return <PageErrorPanel i18n={i18n} error={error} retry={retry} standalone={standalone} />;
}

/**
 * PageError with its translator passed in, for global-error, which has no I18nProvider. `reload`
 * makes the start page a plain link, a full page load, for when the root layout itself failed.
 */
export function PageErrorPanel({
  i18n: { t },
  error,
  retry,
  standalone,
  reload = false,
}: ErrorPageProps & { i18n: I18n; standalone?: boolean; reload?: boolean }) {
  const digest = errorDigest(error);
  const home = (
    <>
      <House aria-hidden />
      {t("errors.page.home")}
    </>
  );
  return (
    <StatusPanel
      tone="danger"
      icon={<TriangleAlert className="size-6" aria-hidden />}
      title={t("errors.page.errorTitle")}
      body={t("errors.page.errorBody")}
      note={digest && t("errors.page.reference", { digest })}
      standalone={standalone}
    >
      <Button variant="primary" onClick={() => retry()}>
        <RotateCw aria-hidden />
        {t("errors.page.retry")}
      </Button>
      {reload ? (
        // After the root layout itself failed, this loads a fresh document rather than navigating in this one.
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        <a href="/" className={btn.secondary}>
          {home}
        </a>
      ) : (
        <Link href="/" className={btn.secondary}>
          {home}
        </Link>
      )}
    </StatusPanel>
  );
}

import { Suspense } from "react";
import { GoogleSignIn } from "@/components/google-sign-in";
import { DevEmailSignIn } from "@/components/dev-email-sign-in";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Notice } from "@/components/ui";
import { APP_NAME } from "@/lib/app-name";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n/core";

export const generateMetadata = pageTitle("login.title");

/** Errors passed back to /login as `?error=` (from the OAuth callback and requireStaff). */
const urlErrors: Record<string, MessageKey> = {
  oauth: "login.errors.oauth",
  "no-profile": "login.errors.noProfile",
};

export default async function LoginPage({ searchParams }: PageProps<"/[lang]/login">) {
  const { t } = await getI18n();
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-4">
      <p className="text-2xl font-bold tracking-[-0.01em] text-pine">{APP_NAME}</p>

      <div className="w-full max-w-md rounded-[var(--radius-room)] bg-surface p-6 shadow-[var(--shadow-card)] sm:p-8">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-bold">{t("login.welcome")}</h1>
          <p className="mt-1 text-sm text-mute">{t("login.subtitle")}</p>
        </div>

        <Suspense>
          <UrlError searchParams={searchParams} />
        </Suspense>

        <GoogleSignIn />
        <DevEmailSignIn />
      </div>

      <div className="text-sm">
        <LanguageSwitcher />
      </div>
    </main>
  );
}

async function UrlError({ searchParams }: { searchParams: PageProps<"/[lang]/login">["searchParams"] }) {
  const { error } = await searchParams;
  const key = typeof error === "string" ? urlErrors[error] : undefined;
  if (!key) return null;
  const { t } = await getI18n();
  return (
    <div className="mb-4">
      <Notice>{t(key)}</Notice>
    </div>
  );
}

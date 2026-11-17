import { Suspense } from "react";
import { CalendarClock } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { LanguageSwitcher } from "@/components/language-switcher";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n/core";
import { signInWithGoogle } from "./actions";

export const generateMetadata = pageTitle("login.title");

/** Errors passed back to /login as `?error=` (from the OAuth callback and requireStaff). */
const urlErrors: Record<string, MessageKey> = {
  oauth: "login.errors.oauth",
  "no-profile": "login.errors.noProfile",
};

export default async function LoginPage({ searchParams }: PageProps<"/[lang]/login">) {
  const { t } = await getI18n();
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 bg-slate-100 p-4 dark:bg-slate-950">
      <div className="flex items-center gap-2 text-lg font-medium">
        <span className="flex size-7 items-center justify-center rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900">
          <CalendarClock className="size-4" aria-hidden />
        </span>
        unitakip
      </div>

      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-semibold">{t("login.welcome")}</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{t("login.subtitle")}</p>
        </div>

        <Suspense>
          <UrlError searchParams={searchParams} />
        </Suspense>

        <ActionForm action={signInWithGoogle} className="flex flex-col gap-2">
          <SubmitButton
            variant="secondary"
            className="h-10 w-full gap-2 !border-slate-200 text-sm shadow-xs dark:!border-slate-700"
          >
            <GoogleIcon />
            {t("login.google")}
          </SubmitButton>
        </ActionForm>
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
    <p
      role="alert"
      className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300"
    >
      {t(key)}
    </p>
  );
}

/** Google "G" mark (lucide has no brand icons). */
function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4">
      <path
        fill="currentColor"
        d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"
      />
    </svg>
  );
}

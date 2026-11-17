import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Hourglass, LogOut, RefreshCw } from "lucide-react";
import { hasAppAccess, requireUser } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { signOut } from "@/app/[lang]/login/actions";
import { btn } from "@/components/ui";
import { LanguageSwitcher } from "@/components/language-switcher";

export const generateMetadata = pageTitle("waiting.title");

/**
 * Waiting room for signed-in users without app access: new accounts (`pending`) until an admin
 * approves them, and students (no student features yet). requireStaff() sends them here.
 */
export default function WaitingPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 bg-slate-100 p-4 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <Suspense>
          <WaitingRoom />
        </Suspense>
      </div>
      <div className="text-sm">
        <LanguageSwitcher />
      </div>
    </main>
  );
}

async function WaitingRoom() {
  const [{ user }, { t }] = await Promise.all([requireUser(), getI18n()]);
  if (hasAppAccess(user.role)) redirect("/");
  const student = user.role === "student";

  return (
    <>
      <span className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
        <Hourglass className="size-6" aria-hidden />
      </span>
      <h1 className="text-xl font-semibold">{t(student ? "waiting.studentHeading" : "waiting.heading")}</h1>
      <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
        {t(student ? "waiting.studentBody" : "waiting.body")}
      </p>
      <p className="mt-4 text-sm">{t("waiting.signedInAs", { email: user.email })}</p>
      <div className="mt-6 flex justify-center gap-2">
        <Link href="/" className={btn.secondary}>
          <RefreshCw aria-hidden />
          {t("waiting.checkAgain")}
        </Link>
        <form action={signOut}>
          <button type="submit" className={btn.ghost}>
            <LogOut aria-hidden />
            {t("nav.signOut")}
          </button>
        </form>
      </div>
    </>
  );
}

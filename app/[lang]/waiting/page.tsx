import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Hourglass, LogOut, RefreshCw } from "lucide-react";
import { homePath } from "@/lib/access";
import { landingPath } from "@/modules/registry";
import { requireUser } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { signOut } from "@/app/[lang]/login/actions";
import { btn } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { LanguageSwitcher } from "@/components/language-switcher";

export const generateMetadata = pageTitle("waiting.title");

/**
 * Waiting room for signed-in users without access: new accounts (`pending`) until an admin
 * approves them, and student-role users without a linked, active Student. requireStaff() and
 * requireStudent() send them here.
 */
export default function WaitingPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-4">
      <div className="w-full max-w-md rounded-[var(--radius-room)] bg-surface p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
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
  const home = homePath(user);
  if (home !== "/waiting") redirect(landingPath(user));
  const student = user.role === "student";

  return (
    <>
      <span className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-warn-soft text-warn">
        <Hourglass className="size-6" aria-hidden />
      </span>
      <h1 className="text-xl font-bold">{t(student ? "waiting.studentHeading" : "waiting.heading")}</h1>
      <p className="mt-2 text-sm text-mute">
        {t(student ? "waiting.studentBody" : "waiting.body")}
      </p>
      <p className="mt-4 text-sm">{t("waiting.signedInAs", { email: user.email })}</p>
      <div className="mt-6 flex justify-center gap-2">
        <Link href="/" className={btn.secondary}>
          <RefreshCw aria-hidden />
          {t("waiting.checkAgain")}
        </Link>
        <form action={signOut}>
          <Button type="submit" variant="ghost">
            <LogOut aria-hidden />
            {t("nav.signOut")}
          </Button>
        </form>
      </div>
    </>
  );
}

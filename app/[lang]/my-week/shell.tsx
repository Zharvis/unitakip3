import { LogOut } from "lucide-react";
import { getI18n } from "@/lib/i18n/server";
import { signOut } from "@/app/[lang]/login/actions";
import { LanguageSwitcher } from "@/components/language-switcher";
import { btn } from "@/components/ui";

/** The Student account pages' own minimal header (they live outside the staff layout). */
export function MyWeekShell({
  name,
  wide,
  children,
}: {
  name?: string;
  /** Room for the plan editor's week grid. */
  wide?: boolean;
  children?: React.ReactNode;
}) {
  const width = wide ? "max-w-5xl" : "max-w-2xl";
  return (
    <>
      <header className="sticky top-0 z-30 bg-surface/90 shadow-[var(--shadow-bar)] backdrop-blur-md">
        <div className={`mx-auto flex ${width} items-center gap-3 px-4 py-2.5`}>
          <span className="text-xl font-bold tracking-[-0.01em] text-pine">unitakip</span>
          {name && <span className="ms-auto truncate text-sm font-semibold">{name}</span>}
          <span className={`text-sm ${name ? "" : "ms-auto"}`}>
            <LanguageSwitcher />
          </span>
          {name && <SignOutButton />}
        </div>
      </header>
      <main className={`mx-auto flex w-full ${width} flex-1 flex-col gap-4 px-4 py-5`}>{children}</main>
    </>
  );
}

async function SignOutButton() {
  const { t } = await getI18n();
  return (
    <form action={signOut}>
      <button type="submit" className={`${btn.ghost} !px-2`} title={t("nav.signOut")}>
        <LogOut aria-hidden />
        <span className="sr-only">{t("nav.signOut")}</span>
      </button>
    </form>
  );
}

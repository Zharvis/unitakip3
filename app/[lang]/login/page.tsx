import { LogIn } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { LanguageSwitcher } from "@/components/language-switcher";
import { input, label } from "@/components/ui";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { signIn } from "./actions";

export const generateMetadata = pageTitle("login.title");

export default async function LoginPage() {
  const { t } = await getI18n();
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-4">
      <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h1 className="mb-1 text-xl font-semibold">unitakip</h1>
        <p className="mb-6 text-sm text-slate-500">{t("login.subtitle")}</p>
        <ActionForm action={signIn} className="flex flex-col gap-4">
          <label className={label}>
            {t("login.email")}
            <input name="email" type="email" required autoComplete="email" className={input} />
          </label>
          <label className={label}>
            {t("login.password")}
            <input name="password" type="password" required autoComplete="current-password" className={input} />
          </label>
          <SubmitButton>
            <LogIn aria-hidden />
            {t("login.submit")}
          </SubmitButton>
        </ActionForm>
      </div>
      <div className="text-sm">
        <LanguageSwitcher />
      </div>
    </main>
  );
}

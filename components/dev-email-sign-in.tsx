import { ActionForm, SubmitButton } from "@/components/action-form";
import { input, label } from "@/components/ui";
import { getI18n } from "@/lib/i18n/server";
import { signInWithPasswordDev } from "@/app/[lang]/login/actions";
import { isLocalSupabase } from "@/lib/dev-auth";

/**
 * Dev-only email + password sign-in, shown only against the local Supabase stack (see
 * lib/dev-auth.ts). Google OAuth isn't configured locally; this signs in the seeded dev logins
 * (supabase/seed.sql).
 */
export async function DevEmailSignIn() {
  if (!isLocalSupabase()) return null;
  const { t } = await getI18n();
  return (
    <div className="mt-6 border-t border-dashed border-mute/30 pt-6">
      <p className="mb-3 text-xs font-bold uppercase tracking-wide text-warn">{t("login.dev.heading")}</p>
      <ActionForm action={signInWithPasswordDev} className="flex flex-col gap-2">
        <label className={label}>
          {t("login.dev.email")}
          <input type="email" name="email" required autoComplete="username" className={input} />
        </label>
        <label className={label}>
          {t("login.dev.password")}
          <input type="password" name="password" required autoComplete="current-password" className={input} />
        </label>
        <SubmitButton variant="secondary" className="h-10 w-full text-sm">
          {t("login.dev.submit")}
        </SubmitButton>
      </ActionForm>
    </div>
  );
}

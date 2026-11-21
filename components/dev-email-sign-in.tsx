import { ActionForm, SubmitButton } from "@/components/action-form";
import { input, label } from "@/components/ui";
import { getI18n } from "@/lib/i18n/server";
import { signInWithEmailDev } from "@/app/[lang]/login/actions";
import { isLocalSupabase, MAILPIT_URL } from "@/lib/dev-auth";

/**
 * Dev-only magic-link sign-in, shown only against the local Supabase stack (see lib/dev-auth.ts).
 * Google OAuth isn't configured locally; this signs in the seeded dev logins (supabase/seed.sql) or new users.
 */
export async function DevEmailSignIn() {
  if (!isLocalSupabase()) return null;
  const { t } = await getI18n();
  return (
    <div className="mt-6 border-t border-dashed border-mute/30 pt-6">
      <p className="mb-3 text-xs font-bold uppercase tracking-wide text-warn">{t("login.dev.heading")}</p>
      <ActionForm action={signInWithEmailDev} className="flex flex-col gap-2">
        <label className={label}>
          {t("login.dev.email")}
          <input type="email" name="email" required autoComplete="email" className={input} />
        </label>
        <SubmitButton variant="secondary" className="h-10 w-full text-sm">
          {t("login.dev.submit")}
        </SubmitButton>
        <a href={MAILPIT_URL} target="_blank" rel="noreferrer" className="text-center text-xs text-mute hover:text-ink hover:underline">
          {t("login.dev.inbox")}
        </a>
      </ActionForm>
    </div>
  );
}

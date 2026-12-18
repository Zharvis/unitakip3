import { ActionForm, SubmitButton } from "@/components/action-form";
import { getI18n } from "@/lib/i18n/server";
import { signInWithPasswordDev } from "@/app/[lang]/login/actions";
import { devLogins, isLocalSupabase } from "@/lib/dev-auth";

/**
 * Dev-only sign-in, shown only against the local Supabase stack (see lib/dev-auth.ts). Google OAuth
 * isn't configured locally; one button per seeded dev login (supabase/seed.sql) signs in by email +
 * password under the hood.
 */
export async function DevEmailSignIn() {
  if (!isLocalSupabase()) return null;
  const { t } = await getI18n();
  return (
    <div className="mt-6 border-t border-dashed border-mute/30 pt-6">
      <p className="mb-3 text-xs font-bold uppercase tracking-wide text-warn">{t("login.dev.heading")}</p>
      <ActionForm action={signInWithPasswordDev} className="flex flex-col gap-2">
        {devLogins.map((l) => (
          <SubmitButton key={l.key} name="login" value={l.key} variant="secondary" className="h-10 w-full text-sm">
            {l.label}
          </SubmitButton>
        ))}
      </ActionForm>
    </div>
  );
}

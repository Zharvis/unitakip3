import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { getI18n } from "@/lib/i18n/server";
import { signInWithPasswordDev } from "@/app/[lang]/login/actions";
import { devLogins, isLocalSupabase } from "@/lib/dev-auth";

/**
 * Dev-only sign-in, shown only against the local Supabase stack (see lib/dev-auth.ts). Google OAuth
 * isn't configured locally; pick one of the seeded dev logins (supabase/seed.sql) from a dropdown,
 * signed in by email + password under the hood.
 */
export async function DevEmailSignIn() {
  if (!isLocalSupabase()) return null;
  const { t } = await getI18n();
  const items = devLogins.map((l) => ({ value: l.key, label: l.label }));
  return (
    <div className="mt-6 border-t border-dashed border-mute/30 pt-6">
      <p className="mb-3 text-xs font-bold uppercase tracking-wide text-warn">{t("login.dev.heading")}</p>
      <ActionForm action={signInWithPasswordDev} className="flex flex-col gap-2">
        <Field>
          <FieldLabel>{t("login.dev.login")}</FieldLabel>
          <Select name="login" required items={items} defaultValue={devLogins[0].key}>
            <SelectTrigger />
            <SelectContent>
              {items.map((l) => (
                <SelectItem key={l.value} value={l.value}>
                  {l.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <SubmitButton variant="secondary" className="h-10 w-full text-sm">
          {t("login.dev.submit")}
        </SubmitButton>
      </ActionForm>
    </div>
  );
}

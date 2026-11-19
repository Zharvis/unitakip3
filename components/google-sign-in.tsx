import { ActionForm, SubmitButton } from "@/components/action-form";
import { getI18n } from "@/lib/i18n/server";
import { signInWithGoogle } from "@/app/[lang]/login/actions";

/** The "Sign in with Google" button, shared by the landing and login pages. */
export async function GoogleSignIn() {
  const { t } = await getI18n();
  return (
    <ActionForm action={signInWithGoogle} className="flex flex-col gap-2">
      <SubmitButton variant="secondary" className="h-10 w-full gap-2 text-sm">
        <GoogleIcon />
        {t("login.google")}
      </SubmitButton>
    </ActionForm>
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

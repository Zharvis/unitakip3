import type { Metadata } from "next";
import { LogIn } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { input, label } from "@/components/ui";
import { signIn } from "./actions";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h1 className="mb-1 text-xl font-semibold">unitakip</h1>
        <p className="mb-6 text-sm text-slate-500">Sign in with your staff account.</p>
        <ActionForm action={signIn} className="flex flex-col gap-4">
          <label className={label}>
            Email
            <input name="email" type="email" required autoComplete="email" className={input} />
          </label>
          <label className={label}>
            Password
            <input name="password" type="password" required autoComplete="current-password" className={input} />
          </label>
          <SubmitButton>
            <LogIn aria-hidden />
            Sign in
          </SubmitButton>
        </ActionForm>
      </div>
    </main>
  );
}

"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { str, type ActionState } from "@/lib/action";

export async function signIn(_prev: ActionState, form: FormData): Promise<ActionState> {
  const supabase = createClient(await cookies());
  const { error } = await supabase.auth.signInWithPassword({
    email: str(form, "email"),
    password: str(form, "password"),
  });
  if (error) {
    return { error: error.code === "invalid_credentials" ? { key: "errors.invalidCredentials" } : { text: error.message } };
  }
  redirect("/");
}

export async function signOut() {
  const supabase = createClient(await cookies());
  await supabase.auth.signOut();
  redirect("/login");
}

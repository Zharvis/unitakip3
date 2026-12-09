// Onboarding through lib/onboarding.ts against the local Supabase stack: who sees the onboarding
// dialog once they've been approved, and that finishing it marks only the caller.
import { describe, expect, it } from "vitest";
import { setupFixtures, signIn } from "@/integration/fixtures";
import * as onboarding from "@/lib/onboarding";

const fx = setupFixtures();

describe("needsOnboarding", () => {
  it.each([
    { who: "a User just approved as staff", user: () => fx.staff(), expected: true },
    { who: "a User still awaiting approval", user: () => fx.pendingUser(), expected: false },
  ])("is $expected for $who", async ({ user, expected }) => {
    const db = await signIn(await user());
    expect(await onboarding.needsOnboarding(db)).toBe(expected);
  });
});

describe("finishOnboarding", () => {
  it("means the approved User never sees the dialog again, while others still do", async () => {
    const db = await signIn(await fx.studentAccount((await fx.student()).id));
    const other = await signIn(await fx.staff());
    await onboarding.finishOnboarding(db);
    expect(await onboarding.needsOnboarding(db)).toBe(false);
    expect(await onboarding.needsOnboarding(other)).toBe(true);
  });

  it("does nothing while the User is still pending, so they see the dialog once approved", async () => {
    const pending = await fx.pendingUser();
    const db = await signIn(pending);
    await onboarding.finishOnboarding(db);

    await fx.db.from("profiles").update({ role: "staff" }).eq("id", pending.id);
    expect(await onboarding.needsOnboarding(db)).toBe(true);
  });
});

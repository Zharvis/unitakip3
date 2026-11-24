// Attendance's tile on Home (its registry entry's hubSummary), against the local stack: staff get
// a line, and a Student account or a user without access gets null, which hides the tile.
import { expect, test } from "vitest";
import { setupFixtures, signIn, type TestUser } from "@/integration/fixtures";
import type { User } from "@/lib/auth";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { registry } from "@/modules/registry";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const i18n = createI18n(localeSettings("en"), en);
const attendance = registry.find((e) => e.manifest.id === "attendance")!;

const viewer = (user: TestUser, role: User["role"], studentId: number | null = null): User => ({
  id: user.id,
  email: user.email,
  fullName: "Test",
  role,
  studentId,
});

test("staff get a line", async () => {
  const user = await fx.staff();

  const summary = await attendance.hubSummary(await signIn(user), i18n, viewer(user, "staff"));

  expect(summary?.line).toBeTruthy();
  expect(summary?.tone).toBeUndefined();
});

test("is null for a Student account", async () => {
  const student = await fx.student();
  const user = await fx.studentAccount(student.id);

  expect(await attendance.hubSummary(await signIn(user), i18n, viewer(user, "student", student.id))).toBeNull();
});

test("is null for a user without access", async () => {
  const user = await fx.pendingUser();

  expect(await attendance.hubSummary(await signIn(user), i18n, viewer(user, "pending"))).toBeNull();
});

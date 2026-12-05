// Pure unit tests for Duties' Notification kinds, settle keys, and inbox/push copy across all
// supported locales (Spec #134, Ticket #140).
import { describe, expect, it } from "vitest";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import de from "@/locales/de/messages.json";
import en from "@/locales/en/messages.json";
import tr from "@/locales/tr/messages.json";
import {
  DUTIES_CLEARED,
  DUTIES_STUDENT_LINK,
  DUTIES_UPDATED,
  dutyStudentSettleKey,
} from "@/modules/duties/notifications";
import { notifications } from "@/modules/registry";

const locales = {
  en: createI18n(localeSettings("en"), en),
  tr: createI18n(localeSettings("tr"), tr),
  de: createI18n(localeSettings("de"), de),
};

describe("Duties Notification kinds and copy", () => {
  it("formats deterministic per-Student settle keys and targets /me/duties", () => {
    expect(dutyStudentSettleKey(42)).toBe("duties:student:42");
    expect(DUTIES_STUDENT_LINK).toBe("/me/duties");
  });

  it("declares duties_updated and duties_cleared for the student shell only, with push on by default", () => {
    const dutiesKinds = notifications.all.filter((k) => k.module === "duties");
    expect(dutiesKinds.map((k) => ({ id: k.id, shell: k.shell, pushEnabled: k.pushEnabled }))).toEqual([
      { id: DUTIES_UPDATED, shell: "student", pushEnabled: true },
      { id: DUTIES_CLEARED, shell: "student", pushEnabled: true },
    ]);

    expect(notifications.forShell("staff").some((k) => k.module === "duties")).toBe(false);
    expect(notifications.byModule("staff").some((g) => g.id === "duties")).toBe(false);

    expect(notifications.byModule("student")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "duties",
          label: "duties.name",
          kinds: [
            expect.objectContaining({ id: DUTIES_UPDATED, pushEnabled: true }),
            expect.objectContaining({ id: DUTIES_CLEARED, pushEnabled: true }),
          ],
        }),
      ]),
    );
  });

  it("renders duties_updated inbox copy with ordered Duty names (single, multiple, and fallback) in en, tr, and de", () => {
    // Single duty
    expect(
      notifications.formatInbox(
        { module: "duties", kind: DUTIES_UPDATED, params: { dutyNames: ["Kitchen cleanup"] } },
        locales.en,
      ),
    ).toEqual({
      title: "Your duties were updated",
      body: "Your duty is now Kitchen cleanup.",
    });

    // Multiple duties preserve order and use locale conjunctions
    expect(
      notifications.formatInbox(
        { module: "duties", kind: DUTIES_UPDATED, params: { dutyNames: ["Kitchen cleanup", "Tea service"] } },
        locales.en,
      ),
    ).toEqual({
      title: "Your duties were updated",
      body: "Your duties are now Kitchen cleanup and Tea service.",
    });

    expect(
      notifications.formatInbox(
        { module: "duties", kind: DUTIES_UPDATED, params: { dutyNames: ["Mutfak", "Çay"] } },
        locales.tr,
      ),
    ).toEqual({
      title: "Temizlikleriniz güncellendi",
      body: "Temizlikleriniz artık Mutfak ve Çay.",
    });

    expect(
      notifications.formatInbox(
        { module: "duties", kind: DUTIES_UPDATED, params: { dutyNames: ["Küche", "Tee"] } },
        locales.de,
      ),
    ).toEqual({
      title: "Deine Dienste wurden aktualisiert",
      body: "Deine Dienste sind jetzt Küche und Tee.",
    });

    // Fallback when params omit dutyNames
    for (const i18n of Object.values(locales)) {
      const fallback = notifications.formatInbox(
        { module: "duties", kind: DUTIES_UPDATED, params: {} },
        i18n,
      );
      expect(fallback.title.length).toBeGreaterThan(0);
      expect(fallback.body?.length).toBeGreaterThan(0);
    }
  });

  it("renders duties_cleared inbox copy in en, tr, and de", () => {
    expect(
      notifications.formatInbox({ module: "duties", kind: DUTIES_CLEARED, params: {} }, locales.en),
    ).toEqual({
      title: "No duties assigned",
      body: "You currently have no assigned duties.",
    });

    expect(
      notifications.formatInbox({ module: "duties", kind: DUTIES_CLEARED, params: {} }, locales.tr),
    ).toEqual({
      title: "Atanmış temizlik yok",
      body: "Şu anda size atanmış bir temizlik bulunmuyor.",
    });

    expect(
      notifications.formatInbox({ module: "duties", kind: DUTIES_CLEARED, params: {} }, locales.de),
    ).toEqual({
      title: "Keine Dienste zugeteilt",
      body: "Dir sind derzeit keine Dienste zugeteilt.",
    });
  });

  it("renders personal-data-free Web Push copy in en, tr, and de for both kinds", () => {
    for (const kind of [DUTIES_UPDATED, DUTIES_CLEARED]) {
      for (const [code, i18n] of Object.entries(locales)) {
        const push = notifications.formatPush("duties", kind, i18n);
        expect(push, `${kind} (${code})`).not.toBeNull();
        expect(push!.title.trim().length, `${kind} title (${code})`).toBeGreaterThan(0);
        expect(push!.body.trim().length, `${kind} body (${code})`).toBeGreaterThan(0);
        // Must contain zero ICU placeholders or template fragments.
        expect(`${push!.title} ${push!.body}`).not.toMatch(/[{}]/);
      }
    }
  });
});

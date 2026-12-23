// The Module registry (ADR 0004): the one composition root that knows every Module, in display
// order. The Core's pages and shells (navigation, Home and Settings) read Modules only
// through it, and lint lets nothing else import a Module's entry or manifest.
import "server-only";
import { cache, type ReactNode } from "react";
import type { BadgeTone } from "@/components/ui";
import type { User } from "@/lib/auth";
import type { GroupKind } from "@/lib/group-kind";
import { homePath, type LandingInput } from "@/lib/access";
import type { I18n } from "@/lib/i18n/core";
import type { Supabase as Client } from "@/lib/supabase";
import { coreNotifications, notificationCatalog, type NotificationRenderer } from "@/lib/notifications";
import { inOrder } from "@/lib/home-part";
import type { AttentionItem, StaffHomeContext, StaffHomePart } from "@/lib/staff-home";
import { inPageOrder, type StudentHomeContext, type StudentHomePart } from "@/lib/student-home";
import { pinnedAnnouncementsPart, staffPinnedAnnouncementsPart } from "@/components/pinned-announcements-part";
import { needsAttentionPart } from "@/components/needs-attention-part";
import {
  findModule,
  guestLanding,
  supportsGuests,
  type GuideCounts,
  type InstallShortcut,
  type ModuleManifest,
  type AdministrationCategory,
  type Shell,
} from "@/lib/module-manifest";
import * as attendance from "@/modules/attendance";
import { manifest as attendanceManifest } from "@/modules/attendance/manifest";
import * as duties from "@/modules/duties";
import { manifest as dutiesManifest } from "@/modules/duties/manifest";
import * as schedules from "@/modules/schedules";
import { manifest as schedulesManifest } from "@/modules/schedules/manifest";

/** What a Module's Settings section is rendered with: the signed-in staff member as `viewer`. */
export type SettingsSectionProps = { supabase: Client; i18n: I18n; viewer: User };

/**
 * What a Module's Group panel (ADR 0011) is rendered with: the Group or Club whose page it is on,
 * which the page has already found, and the signed-in staff member as `viewer`.
 */
export type GroupPanelProps = SettingsSectionProps & { group: { id: number; publicId: string; kind: GroupKind } };

/**
 * What a Module's Student panel (ADR 0011) is rendered with: the Student whose page it is on, whom
 * the page has already found, and the signed-in staff member as `viewer`.
 */
export type StudentPanelProps = SettingsSectionProps & {
  student: { id: number; publicId: string; firstName: string; lastName: string; isActive: boolean };
};

/** One Student badge: a short label next to a Student's name on the Students list. */
export type StudentBadge = { label: string; tone?: BadgeTone };

/** What each Module contributes to the Core's pages. */
export type ModuleEntry = {
  manifest: ModuleManifest;
  /**
   * What waits on staff in this Module: items with their count, the page that handles them and a
   * label, in the request's language. The Core shows them on staff Home's needs-attention row and
   * as count badges on the Module's navigation pages (keyed by href); zero counts are dropped.
   */
  attention?(supabase: Client, i18n: I18n): Promise<AttentionItem[]>;
  /**
   * The Module's category of Administration (a Server Component), the whole body of `/administration/<id>`:
   * built from components/settings-layout and settings-editor, read-only for staff and editable
   * behind Edit for admins. Its Server Actions check the admin role themselves.
   */
  settingsSection?(props: SettingsSectionProps): Promise<ReactNode>;
  /**
   * The Module's Group panel (a Server Component): what it shows about one Group or Club on that
   * one's page. The page gives it a loading boundary of its own and shows a notice if it fails.
   */
  groupPanel?(props: GroupPanelProps): Promise<ReactNode>;
  /**
   * The Module's Student panel (a Server Component): what it shows about one Student on the
   * Student page, under the same loading boundary and failure notice as a Group panel.
   */
  studentPanel?(props: StudentPanelProps): Promise<ReactNode>;
  /**
   * The Module's Student badges for the Students list: for the given Students, a few short badges
   * each, in the request's language. Students without a badge are left out.
   */
  studentBadges?(supabase: Client, i18n: I18n, studentIds: readonly number[]): Promise<Map<number, StudentBadge[]>>;
  /**
   * The Module's Group summaries for the Groups and Clubs lists: for the given Groups or Clubs,
   * short summary parts each (shown after Core's member count), in the request's language.
   * Groups or Clubs without summary parts are left out.
   */
  groupSummaries?(supabase: Client, i18n: I18n, groupIds: readonly number[]): Promise<Map<number, string[]>>;
  /**
   * The Module's next session of each Group or Club for the Groups and Clubs lists (such as
   * "Wed 18:00 · Music room"), in the request's language, on a line of its own. Groups or Clubs
   * without a next session are left out.
   */
  groupNextSessions?(supabase: Client, i18n: I18n, groupIds: readonly number[]): Promise<Map<number, string>>;
  /**
   * The Module's parts of staff Home (ADR 0016), stacked by `order`; named for what they show,
   * never for the Module.
   */
  staffHomeParts?: readonly StaffHomePart[];
  /**
   * The Module's parts of a Student account's Home (ADR 0012), each with its column and order
   * there; named for what they show, never for the Module.
   */
  studentHomeParts?: readonly StudentHomePart[];
  /** Inbox renderers for the Notification kinds declared in `manifest.notifications`. */
  notifications?: Record<string, NotificationRenderer>;
};

export const registry: readonly ModuleEntry[] = [
  { manifest: schedulesManifest, ...schedules.registryEntry },
  { manifest: attendanceManifest, ...attendance.registryEntry },
  { manifest: dutiesManifest, ...duties.registryEntry },
];

/** Every Module's manifest, in display order: client-safe, for the shell. */
export const manifests: readonly ModuleManifest[] = registry.map((e) => e.manifest);

/**
 * The Modules that support Guests (ADR 0021), in display order, each with its id and its name's
 * message key: the only ones a Guest can be given access to. None today.
 */
export const guestModules: readonly Pick<ModuleManifest, "id" | "name">[] = manifests
  .filter(supportsGuests)
  .map(({ id, name }) => ({ id, name }));

/** Every Module's install shortcuts, in Module order; the web app manifest serves the shared ones. */
export const installShortcuts: readonly InstallShortcut[] = registry.flatMap((e) => e.manifest.installShortcuts ?? []);

/** Notification kinds over the Core and then each Module, in registry order. */
export const notifications = notificationCatalog(
  coreNotifications,
  registry.map((e) => ({
    id: e.manifest.id,
    label: e.manifest.name,
    notifications: e.manifest.notifications ?? [],
    renderers: e.notifications ?? {},
  })),
);

/**
 * The Module whose page `path` (without a locale prefix) is, or null on a Core page. The Roster's
 * URLs (`/students`, `/groups`, `/clubs`) belong to no Module, the plan editors under them included.
 */
export const moduleAt = (path: string) => findModule(manifests, path);

/**
 * Where a signed-in user opens the app (from "/" and after sign-in), their shell's landing: staff
 * and Student accounts on their Home (ADR 0012, ADR 0016), a Guest on their first Module in registry
 * order (ADR 0021). Users without access get their homePath (the waiting room), and so does a Guest
 * whose only Modules have no Guest pages (`laundry` before its Module exists). Anything asking
 * whether a User has somewhere to go asks this, not homePath.
 */
export function landingPath(user: LandingInput, modules: readonly ModuleManifest[] = manifests): string {
  const home = homePath(user);
  return home === "/guest" ? (guestLanding(modules, user.moduleAccess) ?? "/waiting") : home;
}

/**
 * Where the wordmark of `shell` goes: staff's and a Student account's Home. Guests have none: "/",
 * which the proxy turns into their landing page.
 */
export const shellLanding = (shell: Shell): string => ({ staff: "/home", student: "/me", guest: "/" })[shell];

/** The Modules with a Settings section, in display order, each with its section. */
export const settingsSections = registry.flatMap((e) =>
  e.settingsSection ? [{ module: e.manifest, Section: e.settingsSection }] : [],
);

/** The Modules with a Group panel, in display order, each with its Panel. */
export const groupPanels = registry.flatMap((e) =>
  e.groupPanel ? [{ module: e.manifest, Panel: e.groupPanel }] : [],
);

/** The Modules with a Student panel, in display order, each with its Panel. */
export const studentPanels = registry.flatMap((e) =>
  e.studentPanel ? [{ module: e.manifest, Panel: e.studentPanel }] : [],
);

/** The Core's own parts of a Student account's Home: its pinned Announcements. */
const coreStudentHomeParts: readonly StudentHomePart[] = [pinnedAnnouncementsPart];

/**
 * The parts of a Student account's Home, the Core's and every Module's, in page order (main
 * column, then side, each by order).
 */
export const studentHomeParts: readonly StudentHomePart[] = inPageOrder([
  ...coreStudentHomeParts,
  ...registry.flatMap((e) => e.studentHomeParts ?? []),
]);

/**
 * A Student account's Home for `ctx`: the parts with something to show, in page order, each with
 * its data and view. The Home page loads each part in a boundary of its own instead.
 */
export async function studentHome(ctx: StudentHomeContext) {
  const loaded = await Promise.all(
    studentHomeParts.map(async ({ id, column, load }) => {
      const part = await load(ctx);
      return part && { id, column, ...part };
    }),
  );
  return loaded.filter((p) => p !== null);
}

/**
 * Each Module's attention items, by Module id in Module order. A Module that throws is logged and
 * left out, so the navigation and Home still show the rest.
 */
export async function attentionByModule<E extends Pick<ModuleEntry, "manifest" | "attention">>(
  entries: readonly E[],
  supabase: Client,
  i18n: I18n,
): Promise<[id: string, items: AttentionItem[]][]> {
  return Promise.all(
    entries.map(async (e): Promise<[string, AttentionItem[]]> => {
      try {
        return [e.manifest.id, (await e.attention?.(supabase, i18n)) ?? []];
      } catch (error) {
        console.error(`Needs attention of ${e.manifest.id} failed`, error);
        return [e.manifest.id, []];
      }
    }),
  );
}

/** The navigation's count badges from the Modules' attention items: per Module id, keyed by href, zero counts left out. */
export function navCounts(byModule: readonly (readonly [string, readonly AttentionItem[]])[]): Record<string, GuideCounts> {
  return Object.fromEntries(
    byModule.flatMap(([id, items]) => {
      const counted = items.filter((i) => i.count > 0);
      return counted.length > 0
        ? [[id, Object.fromEntries(counted.map((i) => [i.href, { n: i.count, label: i.label }]))]]
        : [];
    }),
  );
}

/**
 * Every Module's attention items, read once per request (React's `cache()`, keyed by the client and
 * i18n, both memoised per request) for the staff shell's badges and Home's needs-attention row.
 */
const registryAttention = cache((supabase: Client, i18n: I18n) => attentionByModule(registry, supabase, i18n));

/** Every Module's needs-attention items for staff Home, in Module order. */
const moduleAttention = async ({ supabase, i18n }: StaffHomeContext): Promise<AttentionItem[]> =>
  (await registryAttention(supabase, i18n)).flatMap(([, items]) => items);

/**
 * The parts of staff Home, the Core's (needs attention, pinned Announcements) and every Module's,
 * in page order. The Home page loads each in a boundary of its own.
 */
export const staffHomeParts: readonly StaffHomePart[] = inOrder([
  needsAttentionPart(moduleAttention),
  staffPinnedAnnouncementsPart,
  ...registry.flatMap((e) => e.staffHomeParts ?? []),
]);

/**
 * Administration's categories, in order: General, one per Module with a Settings section (the
 * Module's id), and Users (admins only: left out for everyone else).
 */
export function administrationCategories(isAdmin: boolean): readonly AdministrationCategory[] {
  const categories: AdministrationCategory[] = [
    { id: "general", label: "settings.general" },
    ...settingsSections.map(({ module }) => ({ id: module.id, label: module.name })),
    { id: "users", label: "admin.title", adminOnly: true },
  ];
  return categories.filter((c) => isAdmin || !c.adminOnly);
}

/** Every Module's staff navigation counts, keyed by Module id: its attention items by href. */
export async function guideCounts(supabase: Client, i18n: I18n): Promise<Record<string, GuideCounts>> {
  return navCounts(await registryAttention(supabase, i18n));
}

/** Runs a per-id read across `entries`, logging and dropping any Module that throws; in Module order. */
async function readEach<M, E extends { manifest: { id: string } }>(
  entries: readonly E[],
  label: string,
  read: (entry: E) => Promise<M | undefined> | undefined,
): Promise<(M | undefined)[]> {
  return Promise.all(
    entries.map(async (e) => {
      try {
        return await read(e);
      } catch (error) {
        console.error(`${label} of ${e.manifest.id} failed`, error);
        return undefined;
      }
    }),
  );
}

/**
 * Runs a per-id read across `entries`, logging and dropping any Module that throws, and merges
 * each id's non-empty items in Module order.
 */
export async function mergeModuleItems<T, E extends { manifest: { id: string } }>(
  entries: readonly E[],
  label: string,
  ids: readonly number[],
  read: (entry: E) => Promise<Map<number, T[]> | undefined> | undefined,
): Promise<Map<number, T[]>> {
  const merged = new Map<number, T[]>();
  if (ids.length === 0) return merged;
  for (const map of await readEach(entries, label, read)) {
    for (const [id, own] of map ?? []) {
      if (own.length === 0) continue;
      merged.set(id, [...(merged.get(id) ?? []), ...own]);
    }
  }
  return merged;
}

/**
 * Runs a per-id read across `entries`, logging and dropping any Module that throws, and keeps each
 * id's value from the first Module (in Module order) that has one.
 */
export async function firstModuleValue<T, E extends { manifest: { id: string } }>(
  entries: readonly E[],
  label: string,
  ids: readonly number[],
  read: (entry: E) => Promise<Map<number, T> | undefined> | undefined,
): Promise<Map<number, T>> {
  const first = new Map<number, T>();
  if (ids.length === 0) return first;
  for (const map of await readEach(entries, label, read)) {
    for (const [id, value] of map ?? []) if (!first.has(id)) first.set(id, value);
  }
  return first;
}

/**
 * Every Module's Student badges for the given Students, each Student's in Module order. A Module
 * whose badges fail is logged and left out, so the Students list still shows.
 */
export function studentBadges(
  supabase: Client,
  i18n: I18n,
  studentIds: readonly number[],
): Promise<Map<number, StudentBadge[]>> {
  return mergeModuleItems(registry, "Student badges", studentIds, (e) =>
    e.studentBadges?.(supabase, i18n, studentIds),
  );
}

/**
 * Every Module's Group summary parts for the given Groups or Clubs, each Group's in Module order.
 * A Module whose summaries fail is logged and left out, so the list still shows Core data.
 */
export function groupSummaries(
  supabase: Client,
  i18n: I18n,
  groupIds: readonly number[],
): Promise<Map<number, string[]>> {
  return mergeModuleItems(registry, "Group summaries", groupIds, (e) =>
    e.groupSummaries?.(supabase, i18n, groupIds),
  );
}

/**
 * The next session of each of the given Groups or Clubs, from the first Module (in registry order)
 * that knows one. A Module whose sessions fail is logged and left out.
 */
export function groupNextSessions(
  supabase: Client,
  i18n: I18n,
  groupIds: readonly number[],
): Promise<Map<number, string>> {
  return firstModuleValue(registry, "Group next sessions", groupIds, (e) =>
    e.groupNextSessions?.(supabase, i18n, groupIds),
  );
}

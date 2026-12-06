// The Module registry (ADR 0004): the one composition root that knows every Module, in display
// order. The Core's pages and shells (navigation, Home, History and Settings) read Modules only
// through it, and lint lets nothing else import a Module's entry or manifest.
import "server-only";
import type { ReactNode } from "react";
import type { BadgeTone } from "@/components/ui";
import type { User } from "@/lib/auth";
import type { GroupKind } from "@/lib/group-kind";
import { homePath } from "@/lib/access";
import type { I18n } from "@/lib/i18n/core";
import type { Supabase as Client } from "@/lib/supabase";
import { coreHistory, historyCatalog, type HistoryDescriber } from "@/lib/history";
import { coreNotifications, notificationCatalog, type NotificationRenderer } from "@/lib/notifications";
import { inPageOrder, type StudentHomeContext, type StudentHomePart } from "@/lib/student-home";
import { pinnedAnnouncementsPart } from "@/components/pinned-announcements-part";
import {
  findModule,
  type GuideCounts,
  type ModuleManifest,
  type SettingsCategory,
  type Shell,
} from "@/lib/module-manifest";
import * as attendance from "@/modules/attendance";
import { manifest as attendanceManifest } from "@/modules/attendance/manifest";
import * as duties from "@/modules/duties";
import { manifest as dutiesManifest } from "@/modules/duties/manifest";
import * as schedules from "@/modules/schedules";
import { manifest as schedulesManifest } from "@/modules/schedules/manifest";

/** A link on a Module's tile on Home that its summary chooses (into an open item, say). */
export type HubLink = { label: string; href: string };

/**
 * A tile's live line on Home, with an optional attention tone and optional links, which Home
 * shows before the manifest's shortcuts; null hides the tile.
 */
export type HubSummary = { line: string; tone?: "attention"; links?: readonly HubLink[] } | null;

/** What a Module's Settings section is rendered with: the signed-in staff member as `viewer`. */
export type SettingsSectionProps = { supabase: Client; i18n: I18n; viewer: User };

/**
 * What a Module's Group panel (ADR 0011) is rendered with: the Group or Club whose page it is on,
 * which the page has already found, and the signed-in staff member as `viewer`.
 */
export type GroupPanelProps = SettingsSectionProps & { group: { id: number; kind: GroupKind } };

/**
 * What a Module's Student panel (ADR 0011) is rendered with: the Student whose page it is on, whom
 * the page has already found, and the signed-in staff member as `viewer`.
 */
export type StudentPanelProps = SettingsSectionProps & {
  student: { id: number; firstName: string; lastName: string; isActive: boolean };
};

/** One Student badge: a short label next to a Student's name on the Students list. */
export type StudentBadge = { label: string; tone?: BadgeTone };

/** What each Module contributes to the Core's pages. */
export type ModuleEntry = {
  manifest: ModuleManifest;
  /** Home's tile summary for `viewer`, in the request's language and facility-local times. */
  hubSummary(supabase: Client, i18n: I18n, viewer: User): Promise<HubSummary>;
  /** Count badges on the Module's staff navigation sections, keyed by section href. */
  guideCounts?(supabase: Client, i18n: I18n): Promise<GuideCounts>;
  /**
   * The Module's category of Settings (a Server Component), the whole body of `/settings/<id>`:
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
   * The Module's parts of a Student account's Home (ADR 0012), each with its column and order
   * there; named for what they show, never for the Module.
   */
  studentHomeParts?: readonly StudentHomePart[];
  /** How History lists and reads the Module's audit entries; every table it audits is claimed here. */
  history?: HistoryDescriber;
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

/** History over the Core's kinds and then each Module's, filterable by Module and kind. */
export const history = historyCatalog(
  { id: "core", label: "history.modules.core", describer: coreHistory },
  registry.flatMap((e) => (e.history ? [{ id: e.manifest.id, label: e.manifest.name, describer: e.history }] : [])),
);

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
 * on the Live board, Student accounts on their Home (ADR 0012). Users without access get their
 * homePath (the waiting room).
 */
export function landingPath(user: Parameters<typeof homePath>[0]): string {
  const home = homePath(user);
  const shell: Shell | null = home === "/home" ? "staff" : home === "/me" ? "student" : null;
  return (shell && shellLanding(shell)) || home;
}

/**
 * Where `shell` opens (also the wordmark's target): for staff the first Module's first section,
 * for a Student account its Home, which is one page of its own data (ADR 0012).
 */
export const shellLanding = (shell: Shell): string | undefined =>
  shell === "student" ? "/me" : manifests[0]?.sections[shell][0]?.href;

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
 * column, then side, each by order). `module` is "core" for the Core's own.
 */
export const studentHomeParts: readonly (StudentHomePart & { module: string })[] = inPageOrder([
  ...coreStudentHomeParts.map((part) => ({ ...part, module: "core" })),
  ...registry.flatMap((e) => (e.studentHomeParts ?? []).map((part) => ({ ...part, module: e.manifest.id }))),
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

/** Settings' categories: General, then one per Module with a Settings section, in display order. */
export const settingsCategories: readonly SettingsCategory[] = [
  { id: "general", label: "settings.general", coreIcon: "settings" },
  ...settingsSections.map(({ module }) => ({ id: module.id, label: module.name, icon: module.icon })),
];

/** Every Module's staff navigation counts, keyed by Module id. */
export async function guideCounts(supabase: Client, i18n: I18n): Promise<Record<string, GuideCounts>> {
  const loaded = await Promise.all(
    registry.map(async (e) => [e.manifest.id, await e.guideCounts?.(supabase, i18n)] as const),
  );
  return Object.fromEntries(loaded.filter((pair): pair is readonly [string, GuideCounts] => pair[1] !== undefined));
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
  const loaded = await Promise.all(
    entries.map(async (e) => {
      try {
        return await read(e);
      } catch (error) {
        console.error(`${label} of ${e.manifest.id} failed`, error);
        return undefined;
      }
    }),
  );
  for (const map of loaded) {
    for (const [id, own] of map ?? []) {
      if (own.length === 0) continue;
      merged.set(id, [...(merged.get(id) ?? []), ...own]);
    }
  }
  return merged;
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

// The Module registry (ADR 0004): the one composition root that knows every Module, in display
// order. Core pages (the shells' guide, Home, and later History and Settings) read Modules only
// through it, and lint lets nothing else import a Module's manifest.
import "server-only";
import type { ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { User } from "@/lib/auth";
import type { I18n } from "@/lib/i18n/core";
import { coreHistory, historyCatalog, type HistoryDescriber } from "@/lib/history";
import {
  findModule,
  sectionsAt,
  type GuideCounts,
  type GuideLists,
  type ModuleManifest,
  type Shell,
} from "@/lib/module-manifest";
import * as schedules from "@/modules/schedules";
import { manifest as schedulesManifest } from "@/modules/schedules/manifest";

type Client = SupabaseClient<Database>;

/** A tile's live line on Home, with an optional attention tone; null hides the tile. */
export type HubSummary = { line: string; tone?: "attention" } | null;

/** What a Module's Settings section is rendered with: the signed-in staff member as `viewer`. */
export type SettingsSectionProps = { supabase: Client; i18n: I18n; viewer: User };

/** What each Module contributes to the Core's pages. */
export type ModuleEntry = {
  manifest: ModuleManifest;
  /** Home's tile summary for `viewer`, in the request's language and facility-local times. */
  hubSummary(supabase: Client, i18n: I18n, viewer: User): Promise<HubSummary>;
  /** The staff guide's counts and member lists on the Module's rows, loaded by the shell layout. */
  guideExtras?: {
    counts?(supabase: Client, i18n: I18n): Promise<GuideCounts>;
    lists?(supabase: Client, i18n: I18n): Promise<GuideLists>;
  };
  /**
   * The Module's section of Settings (a Server Component): read-only for staff, editable for admins.
   * Its Server Actions check the admin role themselves.
   */
  settingsSection?(props: SettingsSectionProps): Promise<ReactNode>;
  /** How History lists and reads the Module's audit entries; every table it audits is claimed here. */
  history?: HistoryDescriber;
};

export const registry: readonly ModuleEntry[] = [{ manifest: schedulesManifest, ...schedules.registryEntry }];

/** Every Module's manifest, in display order: client-safe, for the guide. */
export const manifests: readonly ModuleManifest[] = registry.map((e) => e.manifest);

/** History over the Core's kinds and then each Module's, filterable by Module and kind. */
export const history = historyCatalog([
  { id: "core", label: "history.modules.core", describer: coreHistory },
  ...registry.flatMap((e) => (e.history ? [{ id: e.manifest.id, label: e.manifest.name, describer: e.history }] : [])),
]);

/** The Module whose page `path` (without a locale prefix) is, or null on a Core page. */
export const moduleAt = (path: string) => findModule(manifests, path);

/** The guide's rows after Home for `shell` at `path`. */
export const guideSections = (shell: Shell, path: string) => sectionsAt(manifests, shell, path);

/** The Modules with a Settings section, in display order, each with its section. */
export const settingsSections = registry.flatMap((e) =>
  e.settingsSection ? [{ module: e.manifest, Section: e.settingsSection }] : [],
);

/** Every Module's guide counts (the mini rail needs no lists), keyed by Module id. */
export async function guideCounts(supabase: Client, i18n: I18n): Promise<Record<string, GuideCounts>> {
  return collect((e) => e.guideExtras?.counts?.(supabase, i18n));
}

/** Every Module's guide member lists, keyed by Module id. */
export async function guideLists(supabase: Client, i18n: I18n): Promise<Record<string, GuideLists>> {
  return collect((e) => e.guideExtras?.lists?.(supabase, i18n));
}

async function collect<T>(load: (e: ModuleEntry) => Promise<T> | undefined): Promise<Record<string, T>> {
  const loaded = await Promise.all(registry.map(async (e) => [e.manifest.id, await load(e)] as const));
  return Object.fromEntries(loaded.filter((pair): pair is readonly [string, Awaited<T>] => pair[1] !== undefined));
}

// The shape a Module's manifest takes (ADR 0004), and how the guide reads manifests: which Module a
// page belongs to and which sections the guide lists there. Client-safe and Module-agnostic: the
// Module registry (modules/registry.ts) hands the Core the real manifests.
import type { ReactElement } from "react";
import type { LucideProps } from "lucide-react";
import type { MessageKey } from "@/lib/i18n/core";

/** The two shells: the staff app and the Student account's. */
export type Shell = "staff" | "student";

/** An icon as an element (`<Users />`), so a manifest can pass from a Server to a Client Component. */
export type ManifestIcon = ReactElement<LucideProps>;

/** One row of the guide (and the mini rail). */
export type GuideSection = {
  href: string;
  label: MessageKey;
  icon: ManifestIcon;
  /** Current only on this exact path, not below it (a section whose sibling lives under it). */
  exact?: boolean;
  /**
   * Members are listed under the row (from the Module's guide extras), folded after `fold`.
   * `long`: there are usually more than `fold`, so while loading a "Show more" row is held too.
   */
  list?: { fold: number; long?: boolean };
  /** Also a shortcut on the Module's tile on Home. */
  shortcut?: boolean;
};

/** What a Module declares about itself for the guide and Home. Serialisable, so client-safe. */
export type ModuleManifest = {
  /** Lower case; names its folder, migrations, SQL tests, cache tags and messages. */
  id: string;
  name: MessageKey;
  icon: ManifestIcon;
  /** The URL prefixes the Module owns; a page belongs to it at a prefix or below it. */
  prefixes: readonly string[];
  /** Its guide sections per shell, in order; none for a shell the Module doesn't appear in. */
  sections: Record<Shell, readonly GuideSection[]>;
};

/** One member listed under a guide row (a student, Group or Club), already named and sorted. */
export type GuideEntry = {
  href: string;
  name: string;
  /** A round avatar with these letters; without them, a mark in `color` with the name's initial. */
  initials?: string;
  color?: string | null;
  /** Something waits on this member: a Warn dot with this text as its label. */
  flag?: string;
  /** A heading shown just before this member (e.g. its Group). */
  heading?: string;
};

/**
 * What a Module adds to its guide rows once the session is known, keyed by the row's href: a count
 * badge (with its label) and the members listed under the row.
 */
export type GuideCounts = Record<string, { n: number; label: string }>;
export type GuideLists = Record<string, GuideEntry[]>;

/** A guide row: one of the current Module's sections, or on a Core page a Module's link. */
export type GuideRow = GuideSection & { module: string };

/** The current path under one of `prefix`'s whole segments: "/board" owns "/board/x", not "/boards". */
const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** The Module whose page `path` (without a locale prefix) is, or null on a Core page. */
export function findModule<M extends Pick<ModuleManifest, "prefixes">>(modules: readonly M[], path: string): M | null {
  return modules.find((m) => m.prefixes.some((p) => under(path, p))) ?? null;
}

/**
 * The guide's rows after Home at `path`: inside a Module, its sections for the shell; on a Core page,
 * one link per Module (its name and icon) to its first section for the shell.
 */
export function sectionsAt(modules: readonly ModuleManifest[], shell: Shell, path: string): GuideRow[] {
  const current = findModule(modules, path);
  if (current) return current.sections[shell].map((s) => ({ ...s, module: current.id }));
  return modules.flatMap((m) => {
    const first = m.sections[shell][0];
    return first ? [{ href: first.href, label: m.name, icon: m.icon, module: m.id }] : [];
  });
}

/** The shortcuts on a Module's tile on Home for `shell`: its sections marked `shortcut`, in order. */
export function shortcuts(module: ModuleManifest, shell: Shell): readonly GuideSection[] {
  return module.sections[shell].filter((s) => s.shortcut);
}

/** Whether a row is the current page: at its href, or below it unless `exact`. */
export function isCurrent(path: string | undefined, { href, exact }: { href: string; exact?: boolean }) {
  return path !== undefined && (path === href || (!exact && under(path, href)));
}

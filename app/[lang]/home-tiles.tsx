// Home's tiles, shared by staff Home (/home) and a Student account's Home (/me): one tile per
// Module that appears in the shell, in registry order, with its name, its live summary (a line and
// any links it chooses) and its shortcuts for the shell; then, for staff, the Roster's (ADR 0011),
// which the Core supplies and Home renders like a Module's. Home owns no data: each Module's
// registry entry answers its own summary, and the Roster's comes from lib/roster-summary.ts.
import Link from "next/link";
import { Suspense } from "react";
import { AlertCircle, ArrowUpRight } from "lucide-react";
import { grantsOf } from "@/lib/access";
import type { User } from "@/lib/auth";
import type { I18n } from "@/lib/i18n/core";
import { sectionsFor, shortcuts, type Grant, type ManifestIcon, type ModuleManifest, type Shell } from "@/lib/module-manifest";
import { roster } from "@/lib/roster";
import { rosterSummary } from "@/lib/roster-summary";
import type { Supabase } from "@/lib/supabase";
import { Bone } from "@/components/skeleton";
import { registry, type HubLink, type HubSummary, type ModuleEntry } from "@/modules/registry";

/** The signed-in viewer, once the page checked access (requireStaff(), requireStudent()). */
type Session = { supabase: Supabase; viewer: User };

const grid = "grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3";

/** What a tile is made from: a Module's registry entry, or the Roster described the same way. */
type TileSource = {
  manifest: Pick<ModuleManifest, "id" | "name" | "icon" | "sections">;
  hubSummary: ModuleEntry["hubSummary"];
};

/** The Roster's tile: the Core's, after the Modules' as in the switcher. It has sections for staff only. */
const rosterTile: TileSource = { manifest: roster, hubSummary: (supabase, i18n) => rosterSummary(supabase, i18n) };

/**
 * The tiles of `shell` for a User holding `grants`: the Modules with guide sections there for them
 * (Attendance shows to staff and to Roll call takers), then the Roster where it has sections (staff).
 */
const tilesFor = (shell: Shell, grants: readonly Grant[] = []) =>
  [...registry, rosterTile].filter((entry: TileSource) => sectionsFor(entry.manifest, shell, grants).length > 0);
const loading = <Bone className="h-4 w-44" />;

/**
 * Every tile's frame for `shell`, from the manifests and the Roster's definition alone: what Home shows while the page
 * checks access and loads the viewer. Tiles a grant adds come with the viewer.
 */
export function HomeTileFrames({ shell, i18n }: { shell: Shell; i18n: I18n }) {
  return (
    <div className={grid}>
      {tilesFor(shell).map((entry) => (
        <Tile key={entry.manifest.id} entry={entry} shell={shell} t={i18n.t} line={loading} />
      ))}
    </div>
  );
}

/**
 * Every tile for `shell`, for the `session` the page checked. Each summary streams in on its own,
 * so a slow one never holds up another.
 */
export function HomeTiles({ shell, i18n, session }: { shell: Shell; i18n: I18n; session: Session }) {
  const grants = grantsOf(session.viewer);
  return (
    <div className={grid}>
      {tilesFor(shell, grants).map((entry) => (
        <Suspense key={entry.manifest.id} fallback={<Tile entry={entry} shell={shell} grants={grants} t={i18n.t} line={loading} />}>
          <LiveTile entry={entry} shell={shell} grants={grants} i18n={i18n} session={session} />
        </Suspense>
      ))}
    </div>
  );
}

/**
 * A tile with its summary. A null summary hides the tile (the viewer has no access to the
 * Module); one that fails (a Module's or the Roster's) leaves the tile with its name and shortcuts and no line.
 */
async function LiveTile({
  entry,
  shell,
  grants,
  i18n,
  session: { supabase, viewer },
}: {
  entry: TileSource;
  shell: Shell;
  grants: readonly Grant[];
  i18n: I18n;
  session: Session;
}) {
  let summary: HubSummary | undefined;
  try {
    summary = await entry.hubSummary(supabase, i18n, viewer);
  } catch (error) {
    console.error(`Home: the ${entry.manifest.id} summary failed`, error);
  }
  if (summary === null) return null;
  return (
    <Tile
      entry={entry}
      shell={shell}
      grants={grants}
      t={i18n.t}
      line={summary?.line}
      attention={summary?.tone === "attention"}
      links={summary?.links}
    />
  );
}

function TileIcon({ icon, className = "" }: { icon: ManifestIcon; className?: string }) {
  return (
    <span aria-hidden className={`inline-flex shrink-0 items-center justify-center ${className}`}>
      {icon}
    </span>
  );
}

/** Equal-height Module card: neutral icon header, status band, and sunken shortcuts (no white-on-white shadows). */
function Tile({
  entry: { manifest },
  shell,
  grants = [],
  t,
  line,
  attention = false,
  links: chosen = [],
}: {
  entry: TileSource;
  shell: Shell;
  grants?: readonly Grant[];
  t: I18n["t"];
  line?: React.ReactNode;
  attention?: boolean;
  links?: readonly HubLink[];
}) {
  const manifestShortcuts = shortcuts(manifest, shell, grants);
  const primaryHref = sectionsFor(manifest, shell, grants)[0]?.href ?? "/home";
  const name = t(manifest.name);

  return (
    <section className="flex flex-col gap-3.5 rounded-[var(--radius-room)] bg-surface p-5 shadow-[var(--shadow-card)]">
      <div className="flex items-center justify-between gap-3">
        <Link href={primaryHref} className="group flex min-w-0 items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-sunken text-ink-strong [&_svg]:size-5">
            <TileIcon icon={manifest.icon} />
          </span>
          <h2 className="truncate text-base font-bold text-ink-strong transition-colors group-hover:underline">
            {name}
          </h2>
        </Link>
        <Link
          href={primaryHref}
          aria-label={name}
          className="grid size-8 shrink-0 place-items-center rounded-full text-mute transition-colors hover:bg-sunken hover:text-ink [&_svg]:size-4"
        >
          <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
        </Link>
      </div>

      {line && (
        <div
          className={`flex items-start gap-2 rounded-[0.75rem] px-3 py-2 text-sm font-semibold ${
            attention ? "bg-warn-soft text-warn" : "bg-ground text-ink"
          }`}
        >
          {attention && <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" />}
          <div className="min-w-0 flex-1">{line}</div>
        </div>
      )}

      {chosen.length + manifestShortcuts.length > 0 && (
        <nav aria-label={name} className="mt-auto flex flex-wrap gap-2 pt-1">
          {chosen.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-sunken px-3.5 py-2 text-sm font-semibold text-ink-strong transition-colors hover:bg-sunken-hover [&_svg]:size-4 [&_svg]:shrink-0"
            >
              <span>{l.label}</span>
            </Link>
          ))}
          {manifestShortcuts.map((s) => (
            <Link
              key={s.href}
              href={s.href}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-sunken px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-sunken-hover [&_svg]:size-4 [&_svg]:shrink-0"
            >
              <TileIcon icon={s.icon} className="text-mute" />
              <span>{t(s.label)}</span>
            </Link>
          ))}
        </nav>
      )}
    </section>
  );
}

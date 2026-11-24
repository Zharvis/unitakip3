// Home's tiles, shared by staff Home (/home) and a Student account's Home (/me): one tile per
// Module that appears in the shell, in registry order, with its name, its live summary (a line and
// any links it chooses) and its shortcuts for the shell. Home owns no data: each Module's registry
// entry answers its own summary.
import Link from "next/link";
import { Suspense, cloneElement } from "react";
import type { User } from "@/lib/auth";
import type { I18n } from "@/lib/i18n/core";
import { shortcuts, type Shell } from "@/lib/module-manifest";
import type { Supabase } from "@/lib/supabase";
import { Bone } from "@/components/skeleton";
import { btn } from "@/components/ui";
import { registry, type HubLink, type HubSummary, type ModuleEntry } from "@/modules/registry";

/** The signed-in viewer, once the page checked access (requireStaff(), requireStudent()). */
type Session = { supabase: Supabase; viewer: User };

const grid = "grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3";

/** The Modules that appear in `shell`: those with guide sections there (Attendance is staff only). */
const tilesFor = (shell: Shell) => registry.filter((entry) => entry.manifest.sections[shell].length > 0);
const loading = <Bone className="h-5 w-48" />;

/**
 * Every Module's tile frame for `shell`, from the manifests alone: what Home shows while the page
 * checks access and loads the viewer.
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
 * Every Module's tile for `shell`, for the `session` the page checked. Each summary streams in on
 * its own, so a slow Module never holds up another.
 */
export function HomeTiles({ shell, i18n, session }: { shell: Shell; i18n: I18n; session: Session }) {
  return (
    <div className={grid}>
      {tilesFor(shell).map((entry) => (
        <Suspense key={entry.manifest.id} fallback={<Tile entry={entry} shell={shell} t={i18n.t} line={loading} />}>
          <LiveTile entry={entry} shell={shell} i18n={i18n} session={session} />
        </Suspense>
      ))}
    </div>
  );
}

/**
 * A tile with its summary. A null summary hides the tile (the viewer has no access to the
 * Module); one that fails leaves the tile with its name and shortcuts and no line.
 */
async function LiveTile({
  entry,
  shell,
  i18n,
  session: { supabase, viewer },
}: {
  entry: ModuleEntry;
  shell: Shell;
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
    <Tile entry={entry} shell={shell} t={i18n.t} line={summary && <SummaryLine summary={summary} />} links={summary?.links} />
  );
}

function SummaryLine({ summary: { line, tone } }: { summary: NonNullable<HubSummary> }) {
  return tone === "attention" ? (
    <p className="self-start rounded-[0.75rem] bg-warn-soft px-3 py-1.5 text-sm font-semibold text-warn">{line}</p>
  ) : (
    <p className="text-base font-semibold">{line}</p>
  );
}

/** A Module's tile: its name, its line, the links its summary chose and then its shortcuts for `shell`. */
function Tile({
  entry: { manifest },
  shell,
  t,
  line,
  links: chosen = [],
}: {
  entry: ModuleEntry;
  shell: Shell;
  t: I18n["t"];
  line: React.ReactNode;
  links?: readonly HubLink[];
}) {
  const links = shortcuts(manifest, shell);
  const linkClass = `${btn.secondary} min-h-11 px-4`;
  return (
    <section className="flex flex-col gap-3 rounded-[var(--radius-room)] bg-surface p-4 shadow-[var(--shadow-card)]">
      <h2 className="flex items-center gap-2 text-base font-bold">
        {cloneElement(manifest.icon, { "aria-hidden": true, className: "size-5 text-pine" })}
        {t(manifest.name)}
      </h2>
      {line}
      {chosen.length + links.length > 0 && (
        <nav aria-label={t(manifest.name)} className="flex flex-wrap gap-2">
          {chosen.map((l) => (
            <Link key={l.href} href={l.href} className={linkClass}>
              {l.label}
            </Link>
          ))}
          {links.map((s) => (
            <Link key={s.href} href={s.href} className={linkClass}>
              {cloneElement(s.icon, { "aria-hidden": true })}
              {t(s.label)}
            </Link>
          ))}
        </nav>
      )}
    </section>
  );
}

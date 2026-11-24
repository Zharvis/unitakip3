// A Block: a stretch of time in which the resolution rule gives a student one answer (see
// docs/CONTEXT.md). board_at(), board_next() and board_week() return blocks as raw rows; this
// module turns a row into what every screen shows, so the board, the student page and My week
// label a block the same way.

/** Which rule of the resolution rule produced the block. */
export type BlockSource =
  | "exception"
  | "uni_plan"
  | "travel_to_uni"
  | "travel_from_uni"
  | "group"
  | "club"
  | "default";

/** A location, Group or Club, as far as labelling needs it. */
export type Named = { id: number; name: string; color: string | null };

/** A board_at() / board_next() / board_week() row. */
export type BlockRow = {
  location_id: number;
  /** The entry's title; null for the default block and untitled entries. */
  title: string | null;
  source: string;
  /** The Group's or Club's id; set when source = 'group' or 'club'. */
  group_id: number | null;
};

export type Block = {
  source: BlockSource;
  /**
   * Labelled by its source: an Exception by its title, a Group or Club block by the Group's or
   * Club's name, a travel block "To Uni" / "From Uni" (translated), a Uni plan or default block
   * by its location (Uni, Facility).
   */
  label: string;
  /** The entry's title, when it isn't the label. */
  detail: string | null;
  /** The location, when the label doesn't already name it. */
  place: { name: string; color: string | null } | null;
  /** The Group's or Club's colour for their blocks, otherwise the location's. */
  color: string | null;
  /** An Exception. */
  oneOff: boolean;
  /** A Club block, so screens can tell it from a Group block. */
  club: boolean;
};

const SOURCES: readonly string[] = [
  "exception",
  "uni_plan",
  "travel_to_uni",
  "travel_from_uni",
  "group",
  "club",
  "default",
] satisfies BlockSource[];

/** The messages the describer labels travel blocks with. */
export type TravelLabelKey = "board.toUni" | "board.fromUni";
const TRAVEL_LABEL: Partial<Record<BlockSource, TravelLabelKey>> = {
  travel_to_uni: "board.toUni",
  travel_from_uni: "board.fromUni",
};

/**
 * Describes rows using these locations and groups. `groups` holds Groups and Clubs alike (they
 * share one id space). Rows naming unknown ones still get a label. `t` translates the travel
 * labels (the caller's translator, e.g. getI18n().t).
 */
export function blockDescriber({
  locations,
  groups,
  t,
}: {
  locations: Named[];
  groups: Named[];
  t: (key: TravelLabelKey) => string;
}) {
  const locationById = new Map(locations.map((l) => [l.id, l]));
  const groupById = new Map(groups.map((g) => [g.id, g]));

  return function describeBlock(row: BlockRow): Block {
    if (!SOURCES.includes(row.source)) throw new Error(`Unknown block source: ${row.source}`);
    const source = row.source as BlockSource;
    const title = row.title || null;
    const location = locationById.get(row.location_id);
    const fromGroup = source === "group" || source === "club";
    const group = fromGroup && row.group_id !== null ? groupById.get(row.group_id) : undefined;

    const travel = TRAVEL_LABEL[source];

    const label =
      (travel ? t(travel) : source === "exception" ? title : fromGroup ? (group?.name ?? title) : null) ??
      location?.name ??
      "";
    return {
      source,
      label,
      detail: title && title !== label ? title : null,
      place: location && location.name !== label ? { name: location.name, color: location.color } : null,
      color: group?.color ?? location?.color ?? null,
      oneOff: source === "exception",
      club: source === "club",
    };
  };
}

export type DescribeBlock = ReturnType<typeof blockDescriber>;

/**
 * Where a timed Block stands at `instant`: "now" from its start up to (not including) its end,
 * "past" once it has ended, "later" before it starts. A day list marks and shades its rows by it.
 */
export function blockPhase(block: { startsAt: string; endsAt: string }, instant: string): "past" | "now" | "later" {
  const at = Date.parse(instant);
  if (Date.parse(block.endsAt) <= at) return "past";
  return Date.parse(block.startsAt) <= at ? "now" : "later";
}

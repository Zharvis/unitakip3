# Per-Group and per-Club archived plans replace facility-wide Seasons

Schedules originally modelled timetable changes through facility-wide **Seasons** (e.g. "Winter",
"Summer") with one global **Active season** switched by an admin in Settings. In practice, Groups
and Clubs do not change schedules on a shared calendar: one Group keeps the same weekly plan all
year while a Club switches timetables several times or pauses altogether.

We remove Seasons and the Active season setting completely. Instead, each Group and Club (which
share the Group model per ADR 0001) has one directly edited active weekly plan — unnamed and
optionally empty — plus its own list of read-only, immutable **Archived plans**. Each Archived
plan stores an archive timestamp, an optional renameable name, and a snapshot of entries. Any
Staff member can archive a non-empty active plan (clearing the active timetable), rename or
permanently delete an Archived plan, or **activate** an Archived plan — which copies its entries
into the active plan (first auto-archiving the outgoing active plan if non-empty, with an optional
name prompt) while keeping the Archived plan intact. Archived plans never appear on the Live board
or My week; single-plan Groups and Clubs carry zero extra UI overhead.

## Considered options

- **Facility-wide Seasons (previous design).** Rejected: couples every Group and Club to one
  global switch, forces single-plan Groups to duplicate or track Seasons, and makes pausing one
  Club or changing one Group's schedule awkward.
- **Per-Group/Club editable inactive plans or draft → publish.** Rejected: adds unnecessary
  ceremony to everyday schedule edits and blurs what is live vs. saved. Direct editing of the
  active plan stays consistent with Uni plans.
- **Unarchive (move) on reactivation.** Rejected: mutable plans moving in and out of the archive
  require active plans to carry names and separate "reactivate" from "copy". Keeping Archived
  plans as immutable snapshots makes activating and copying a single **Activate** operation, and
  staff can simply delete old Archived plans they no longer need.

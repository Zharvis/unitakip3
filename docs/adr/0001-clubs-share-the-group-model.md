# Clubs share the Group model, told apart by a kind

> Partly superseded by [ADR 0007](0007-per-group-plan-archives.md): Seasons are gone, so a Group or
> Club has one active plan plus its own Archived plans, not one plan per Season. The shared Group
> model with a `kind` stands.

Clubs behave exactly like Groups (members, a weekly plan, Blocks on the board), but they are a
separate domain concept: a Group defines a student like a school class, while Clubs change often, and
some features look only at Groups. We store both in the existing group tables with a `kind`
(`group` / `club`) fixed at creation, rather than in parallel `clubs` / `club_members` /
`club_plan_entries` tables.

## Considered options

- **Separate tables.** Group-only features could never pick up Clubs by accident, but the schema,
  RLS policies, audit triggers and the `board_at` / `board_next` / `board_week` functions would all
  be duplicated, and every future change to one would have to be repeated on the other.
- **One model with a `kind` (chosen).** One implementation of membership, plans and the resolution
  rule. The cost: every Group-only query must filter on `kind = 'group'`, and "at most one Group per
  student" is a constraint on the kind, not on membership as a whole.

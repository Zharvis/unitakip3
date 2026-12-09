# Duty plans are editable after publishing, and past rounds can be recorded

Duty plans used to be fixed once published: archived plans were immutable, and the only way to change
assignments was to go from the shared draft to publish. That gave the Fairness tally and fair-assign
nothing to work with on a facility that already had a rota before the app existed, and no way to
correct a mistake in a published round. Staff can now **record a past round** (an archived Duty plan
created directly with a chosen publish time earlier than the active plan's, notifying nobody),
**edit** the active plan in place or any archived plan, and **delete** archived plans. The active plan
is never deleted. It is only replaced by publishing a new one.

The order of rounds still comes only from the publish time. A plan has no separate "round" or "date"
field, so recording, re-dating or deleting a plan renumbers every later round. Past rounds and edits
go through their own editor, never through the shared draft, so they never block or overwrite the
draft someone is planning in. Editing the active plan notifies active Students whose Duties changed,
just as publishing does. Editing an archived plan or recording a past round notifies nobody.

## Considered options

- **Seed or adjust the Fairness tally directly (per-Student starting counts).** Rejected: it hides
  where the numbers came from, ignores the round window, and leaves the Round matrix with no
  matching history.
- **Allow a backdated publish time when publishing the shared draft.** Rejected: you would have to
  give up the real draft while recording history, and publishing has side effects (archiving the
  active plan, notifying Students) that a past round must not trigger.
- **Correct mistakes only by publishing a new round.** Rejected: it adds a round that never really
  happened and skews fairness.

## Consequences

- Round numbers are no longer stable identifiers. Anything that refers to a round (History text,
  printed readouts) must use the title or publish time rather than `#N`.
- History is no longer append-only per plan. Deletions keep a snapshot of the title, publish time
  and assignments so audit entries still read correctly once the plan is gone.
- Edits and deletes use optimistic concurrency: a write is refused if the plan changed since the
  editor opened it.

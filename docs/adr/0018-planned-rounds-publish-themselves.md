# Planned rounds publish themselves

> Since #335 the interface calls a Planned round a **Scheduled plan** (`docs/CONTEXT.md`) and never says "round"; Scheduled plans are listed in the Draft page's Scheduled publishing section instead of a page of their own.

A Duty plan used to become active only when staff pressed Publish on the shared draft, so a round
could never be prepared ahead for an upcoming Cycle without someone publishing it on the day. Staff can
now turn the shared draft into a **Planned round** with a publish time, line up any number of them,
and the app publishes each one by itself (pg_cron) when its time arrives, exactly like a manual
publish: the plan active at that moment is archived, the Planned round becomes active, and Students
whose Duties changed are notified.

The publish time remains the only thing that orders rounds (ADR 0014). A Cycle can fill it in, but
the round keeps no link to the Cycle and has no end date: it stays active until the next round
replaces it, so a gap between Cycles never leaves the facility without a plan.

## Considered options

- **Bind a round to a Cycle, active from its first to its last day.** Rejected: Cycles may have gaps
  and be edited later, which would leave days with no active plan or silently move a round.
- **Keep one shared draft and add a publish time to it.** Rejected: staff could prepare only one
  round ahead and would be blocked from planning the next one.
- **Remind staff to publish instead of publishing automatically.** Rejected: it keeps the manual
  step that Planned rounds exist to remove.

## Consequences

- A Duty plan has a fourth status, `planned`. Planned rounds count toward the Fairness tally and show
  in the Round matrix, but have no round number until they publish.
- Rounds can now become active with no staff action. Scheduling checks the same rules as publishing;
  gaps that appear later never stop the publish: a retired Duty type is removed, and a deactivated
  Student is published flagged, as on the active plan.
- Missed publishes are caught up in order with their scheduled times, with one Student notification
  for the overall change.

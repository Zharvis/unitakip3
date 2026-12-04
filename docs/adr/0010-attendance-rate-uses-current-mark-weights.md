# The Attendance rate applies today's Mark weights to every past mark

The **Attendance rate** weighs each counted Roll call mark by its **Mark weight** (late might
count as 75% present) and leaves **Not counted** marks out. Weights are an admin setting and can
change. We compute the rate on read with the weights as they are now, so changing a weight also
changes the rates of past periods, last semester's included.

The decisions that shape it:

- **Computed on read, like the Report.** The Report already counts marks on read and stores no
  totals; the rate is one more column of the same read, with no stored numbers that could drift.
- **One answer per mark.** A Roll call mark means the same thing in every period. If weights were
  kept per given mark, two "late" marks could count differently and staff could not tell why
  from the Report.
- **Changes are visible.** Weight changes show in History, so a shift in past rates can be traced
  to who changed which weight and when.

## Considered options

- **Snapshot the weight on each mark when it is given.** Rejected: a migration and a second number
  on every mark, rates that disagree with the current settings, and no clear answer for what
  happens when staff correct a mark later.
- **Versioned weights with validity dates.** Rejected: a lot of model for a setting admins expect
  to tune rarely, and it would still need a rule for marks corrected after a change.

## Consequences

An admin who changes a weight changes historic rates. Settings say so next to the weight. Going
back to snapshots later would mean backfilling a weight onto every past mark.

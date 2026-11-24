# Holiday mode is time-dependent

Holiday mode used to be one global switch, read as it stands now. With Holiday periods (date
ranges an admin enters ahead of time), "Holiday mode is on" in the resolution rule became "the
manual switch is on, or T falls inside a Holiday period", evaluated at T in facility time. A
period runs from facility midnight at the start of its first day to facility midnight after its
last day. The definition lives once in the database (`holiday_at(timestamptz)`); `board_at` uses
it at the instant it resolves, so `board_next` and `board_week`, which sample `board_at`, follow
it, and screens read "is it in effect, and why" through the same function (`lib/holiday.ts`).

The consequence that needs recording: **the answers for other times change**. Before, the board's
time slider showed every past and future instant with today's switch; now an instant inside a
period shows the paused picture and one outside it doesn't, so the board, Coming up next and My
week's calendar show a future holiday correctly. The manual switch still applies to every instant
while it is on, exactly as before (it stays for unplanned closures); it has no history in the rule,
so the slider shows past instants with today's switch, as it always did.

When a period and the manual switch both apply, screens name the period. Overlapping periods are
allowed; the result is the same, and the one that started first is named.

## Considered options

- **Scheduled switching.** A job flips the switch at each period edge. Simpler to read, but the
  slider still couldn't show a future holiday, a missed or late run leaves the board wrong for
  everyone, and every client would depend on the job's timing.
- **Periods only, no switch.** One mechanism, but an unplanned closure would need a one-day period
  entered after the fact, and ending it early would mean editing the period.
- **Periods in the rule, switch kept (chosen).** One time-dependent definition shared by every
  board function and screen; the switch stays for what can't be planned.

# Roll call marks may be prefilled from Exceptions at linked Locations

Until now a Roll call mark was always a staff member's own judgement and never followed from the
schedule. In practice an **Exception** at a place like Home is almost always true: the student is
at home, and staff end up giving the same mark (e.g. "Ev") by hand in every Roll call during it.
So we allow one exception to the rule. Admins link Locations to a Roll call mark (a **Mark link**),
and when a student is added to a Roll call and the Block kept for them is an Exception at a linked
Location, they get that mark straight away (a **Prefilled mark**).

The decisions that shape it:

- **A real mark, not a suggestion.** It counts in the Report and needs no confirmation. A
  separate "suggested" state would have to be handled by every screen, the Report and the
  leave-guard, for the sake of one tap.
- **Given by the schedule, not a person.** It records no marker, so History and "who marked it"
  never credit a person with a judgement they didn't make. Changing it makes it that staff
  member's own mark.
- **Exceptions only.** A dated, one-off Exception is evidence about that day; a weekly Group,
  Club or Uni plan entry is not.
- **Decided by the Block snapshot, once.** It uses the same moment and the same Block the Roll
  call already keeps for each student, so it can't disagree with what staff see next to the
  name, and later edits to the Exception or the link don't change it.
- **The link lives in Attendance.** Locations belong to Schedules and marks to Attendance; under
  ADR 0003 a Module only reads another Module's published interface. Attendance keeps the link
  and reads the Location from the Block, and Schedules knows nothing about marks.
- **Roll call takers get it without the reason.** They see "set automatically", never
  "from Exception", so they still learn nothing about other students' whereabouts (ADR 0008).

## Considered options

- **Keep marks fully manual.** Rejected: staff repeat the same obvious mark every Roll call.
- **A suggested mark staff must confirm.** Rejected: a second "unmarked but suggested" state
  across every screen and the Report, for little gain over correcting the rare wrong one.
- **A mark field on the Location.** Rejected: Schedules would have to know about Attendance's
  marks, against ADR 0003.
- **Prefill from any Block at a linked Location.** Rejected: weekly plans say where a student
  should be, not where they were.

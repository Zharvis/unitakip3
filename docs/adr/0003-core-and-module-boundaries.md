# Core and Module boundaries

unitakip becomes a facility platform of Modules (Schedules first, then Attendance, Laundry
booking, Announcements, Duties). The **Core** is only what more than one Module needs: Users and
roles, Students (including whether they are active), Groups, Clubs and their Memberships, the
audit log and History, localization, facility time (`Europe/Berlin` and its day boundaries) and a
settings mechanism each Module stores its own settings in. Everything that only feeds the
resolution rule belongs to the **Schedules** Module: Locations (system locations included),
Seasons and the Active season, Group and Club plans, Uni plans and their submissions, Travel time,
Outside paused, Holiday mode and Holiday periods, Uni plans expected from, and Exceptions.

The rules a Module follows:

- **Core references.** A Module points at Core rows with foreign keys and cascades on delete by
  default; it may instead keep its record (set null plus a name snapshot) when it has a reason.
  The Core never refers to a Module. (Exceptions since then: the Roll call taker grant,
  ADR 0008, and the ids of the Modules that support Guests, in the check on `module_access`,
  ADR 0021.)
- **Other Modules.** A Module may read another Module only through that Module's published read
  interface (e.g. the board-read module), never its tables, and never writes to it.
  Dependencies between Modules are acyclic. Attendance reading Locations from Schedules is the
  first such case.
- **Audit.** Every Module audits its own tables into the one `audit_log` with the same triggers
  and snapshot rules, and adds its kinds to the one History, which gains a Module filter.
- **Roles.** There are no Module roles or per-Module grants: `pending`, `student`, `staff` and
  `admin` stay the only roles, and each Module states its permissions in terms of them.
  (Exceptions since then: the Roll call taker grant, ADR 0008, and Guests' Module access,
  ADR 0021.)
- **Inactive Students.** A Module keeps an inactive Student's existing records but creates no new
  ones for them; their Student account stays in the waiting room everywhere.
- **No switch.** A Module exists once it is shipped; admins cannot turn one on or off.
- **Schedules is not special.** The Core does not depend on it; it only supplies today's home
  screens.

## Considered options

- **Seasons, Holiday mode and Locations in the Core.** They look facility-wide, but only the
  resolution rule uses them; putting them in the Core would make every Module carry Schedules'
  concepts. A Module that later needs one reads it through Schedules' interface.
- **Module roles** (e.g. a laundry manager). Not needed for one facility of about 55 users; can be
  added when a real case appears.
- **Admin on/off switch per Module.** Deferred: it can be added later (hide from navigation,
  refuse pages and actions) without moving any boundary.
- **Loose ids instead of foreign keys.** Rejected: one database, one installation, and cascades
  keep Module data consistent with the Core.

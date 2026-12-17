# Multi-tenancy by Facility, with a platform-only System admin and Facility code onboarding

unitakip now hosts multiple independent boarding houses (**Facilities**) on a single installation,
superseding the earlier "one facility per installation" limit in `docs/CONTEXT.md`. Every Core and
Module table (Roster, Cycles, Announcements, Notifications, Schedules, Attendance, Duties, and
per-Module settings) is strictly isolated per **Facility** via `facility_id` and RLS on one shared
domain, keeping the generic Landing page (which never names any Facility) and clean unprefixed URLs
(`/home`, `/me`, `/students/k9x2m8`). Fixed `Europe/Berlin` facility time, always-on Modules
(ADR 0003), and globally unique 6-character `public_id`s (ADR 0015) stay unchanged.

The key design choices:

- **At most one Facility per regular User.** Regular Users (`pending`, `student`, `staff`,
  `facility_admin`) belong to at most one Facility (`facility_id`). Keeping Users single-tenant avoids
  multi-facility navigation switchers, mixed inboxes, and cross-tenant push notification routing.
- **`admin` becomes `facility_admin`, plus a platform-only `system_admin`.** The former `admin`
  role is renamed to `facility_admin`, scoped to one Facility (**Staff** = `staff` or
  `facility_admin`). A new `system_admin` role (`facility_id` always null) operates the platform from
  a minimal `/system` shell (**Facilities**, **System admins**, personal **Settings** — no Modules,
  Roster, or Notifications inbox). A System admin creates, renames, and deactivates/reactivates
  Facilities; views and regenerates Facility codes; views a Facility's Users list (name, email, and
  role only) solely to promote/demote `facility_admin`s or remove `pending` Users; manages other
  System admins; and permanently deletes unassigned `pending` Users (`facility_id` null). A System
  admin never accesses any Facility's Students, schedules, Roll calls, Duties, or Announcements.
  Last-admin and no-self-demotion guards apply per Facility for `facility_admin` and globally for
  `system_admin`, while a System admin may freely replace or demote a Facility's `facility_admin`s
  for bootstrapping and recovery.
- **Unified Facility code onboarding in `/waiting`.** Every new `pending` User enters an
  auto-generated 8-character uppercase Crockford Base32 **Facility code** (displayed as `XXXX-XXXX`,
  accepted case-insensitively with spaces and hyphens ignored; viewable and regenerable by System
  admins and that Facility's Facility admins, with no separate join-pause toggle). Code submission
  is rate-limited and returns one generic invalid-code error for nonexistent or inactive Facilities
  to prevent code enumeration. Once attached, a `pending` User sees the Facility's name (plus an
  inactive notice if deactivated) and a **Change facility** button (`facility_id` cleared) until
  approved. Approved Users without access (unlinked/inactive Student accounts, or any User of a
  deactivated Facility) see their status and Facility name without **Change facility**.
- **Remove from facility vs. delete pending User, and transfer privacy.** For Facility admins,
  "delete pending User" becomes **Remove from facility** (clearing `facility_id` while keeping
  `role = pending` and preserving the auth account), preventing cross-tenant deletion of `auth.users`
  and letting a User move to another Facility cleanly (revoke to `pending` → remove from Facility →
  enter the new Facility's code). Only System admins can permanently delete unassigned `pending`
  Users. Notifications and Announcement dismissals are scoped to `facility_id` so a transferred User
  never sees a previous Facility's inbox items; device push subscriptions, language/notification
  preferences, and Onboarding status remain on the User.
- **Starting values and one-time creation-time settings copy.** Every new Facility is seeded with
  minimum system invariants (`schedules_settings`, `attendance_settings`, system locations `Facility`
  and `Uni`, Roll call marks `present`/`absent`/`excused`, and default Duty area `General`). When
  creating a Facility, a System admin may optionally pick **Copy settings from** an existing
  Facility for a one-time atomic copy of Administration catalogs and settings: Locations (names and
  colours of the two system locations plus custom Locations), Roll call titles, active Roll call
  marks (codes, colours, weights, order), re-wired Mark links, Attendance rate band levels, and
  active Duty areas (preserving the default area) plus active Duty types. Operational and dated
  records (Students, Groups, Clubs, Cycles, Holiday periods, plans, Roll calls, Announcements) are
  never copied, and the two Facilities stay completely independent afterwards.
- **Facility lifecycle and migration of existing data.** A Facility carries `name` (editable by
  System admins only), immutable `public_id` (for `/system` URLs, distinct from the rotatable
  `join_code`), `join_code`, and `is_active`. Deactivating a Facility sends all its Users to
  `/waiting`, rejects its Facility code, and skips its scheduled notifications/crons while preserving
  all data; hard-deleting Facilities with data is not offered. Existing single-tenant data and Users
  migrate into one initial active Facility (`admin` → `facility_admin`, keeping existing `pending`
  Users attached), and the first dedicated `system_admin` is promoted via SQL (and seeded locally).

## Considered options

- **Multi-facility membership per User (join table + facility switcher).** Rejected: complicates RLS
  (`current_facility_id()`), inbox/announcement filtering, push notifications, and mobile navigation
  for a rare case; separate Google accounts suffice if a person works across two houses.
- **Super-admin with operational access, or an orthogonal `system_admin` grant on a Facility
  User.** Rejected: boarding-school student schedules and attendance are sensitive personal data, so
  platform administration stays strictly separated from tenant data, and avoiding a "dual-hatted
  acting-as-facility" mode keeps every Facility screen single-tenant.
- **Per-Facility subdomains or URL path prefixes (`/f/<id>/home`).** Rejected: requires wildcard
  DNS/TLS, dynamic Google OAuth redirect URIs, and separate PWA installs, and leaks facility
  identifiers into public URLs.
- **Facility code for students only, with email invites for staff.** Rejected: new Google sign-ins
  carry no role (`pending`), so one Facility code flow lets every student and staff member join
  their Facility's pending queue for the Facility admin to assign the right role.
- **Live shared templates or merging settings into an existing Facility.** Rejected: one-time copy
  at creation keeps Facilities strictly independent and avoids conflict resolution against existing
  Students, plans, or Roll calls.

## Consequences

- An operator who serves as both System admin and Facility admin uses separate Google accounts for
  platform administration and day-to-day Facility work.
- Every tenant table, RLS policy, and RPC scopes by `facility_id`, and former singleton settings
  tables (`schedules_settings`, `attendance_settings`) become one row per Facility.
- `delete_pending_user` splits into Facility-scoped removal (`facility_id` cleared) and
  System-scoped permanent deletion of unassigned `pending` Users.
- The signed-in Facility shell (sidebar / account menu) displays the current Facility's name so
  Users know which Facility they are in, while the public Landing page continues to name none.

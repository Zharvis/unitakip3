# Guests are a role of their own, with access given per Module

Some coming Modules, Laundry booking first, will also be used by third parties: individuals with a
lasting connection to a Facility who are neither Staff nor Students. We add a `guest` role, and a
**Facility admin** gives each Guest access to single Modules. This is the second case ADR 0008 was
waiting for before allowing per-Module grants, and it amends ADR 0003's "no per-Module grants" for
Guests only: Staff and Student accounts still get what their role gives them, and Roll call taker
stays as it is.

Decided now, built as the first slice of Laundry booking: no Module today suits a Guest.

- **Just an account.** A Guest is a User, with no record beside it and no place in the Roster.
  They join like everyone else (Google sign-in, Facility code, approval). Their name starts as
  their Google name and a Facility admin can correct it.
- **Two locks.** A Module declares in code whether it supports Guests; a Facility admin can give
  access only to those, per Guest. Access is on or off, and the Module defines what it allows. A new
  Module is never given to existing Guests by itself.
- **No access, no app.** Approving a Guest takes at least one Module. A Guest left with none keeps
  the role but sees the waiting room. Any role change deletes their Module access, and each Module
  decides what happens to its own records when access ends.
- **No personal data of others.** A Guest never sees a Student's or staff member's name or other
  personal data, in any Module, enforced in the database and not only on screen (a slot taken by
  someone else is just "taken").
- **Their own shell.** Only their Modules' pages, the inbox and the account menu. No Home: they
  open the app on their first Module. No Onboarding tour at first.
- **Notifications, but no Announcements.** They get Notifications only from Modules they have
  access to. "Everyone" keeps meaning Staff and Student accounts, and the interface says so.

## Considered options

- **A Student account with less access.** Rejected: a Student account means a linked Student, who
  is on the board, in Roll calls and in Duties.
- **One list of Modules for all of a Facility's Guests, or every Guest-ready Module for every
  Guest.** Rejected: Guests come for different things, so one may have the laundry and another not.
- **Access levels per Module (view, book).** Deferred until a real case needs them.
- **A Guest record that exists without an account**, so staff could book for them. Rejected: every
  Guest signs in for themselves.
- **An "All Guests" Announcement audience.** Deferred: a Module can reach its Guests with its own
  Notifications.

## Consequences

- Guests need a Google account; no other sign-in is offered.
- RLS keeps denying by default: a Guest reads nothing until a Module's policies check their access
  to that Module. Policies that check only `current_facility_id()` would let Guests in, so none may.
- Code that treats every User as Staff, Student account or waiting (shells, landing page,
  Notification audiences, the Users console) has to learn a third kind.
- The privacy policy has to cover Guests before the first one is approved.

# Announcements are Core, and the Modules follow in a fixed order

ADR 0003 keeps the Core to what more than one Module needs. Announcements are an exception: no
Module needs them, but they are facility-wide communication that belongs to no Module, so they
are a **Core** capability. They have no Home tile and are reached from the inbox, where current
Announcements are pinned above the Notifications. An **Announcement** is its own record, not a
Notification: staff post it to an audience and it stays readable until staff remove it, while
posting one sends a Notification of a Core kind as its delivery (ADR 0005).

The remaining work is built one step at a time, each step getting its own spec only once the
previous one ships: **Attendance → Core Notifications → Announcements → Duties → Laundry
booking**. The facility's need decides the order and risk breaks ties. Core Notifications are built on
their own, with Schedules' Uni plan submission kinds as their first users, so no Module carries a
Core build in its scope. Laundry booking comes last because it is the first Module where Student
accounts write contended data (slots, fairness, no-shows).

## Considered options

- **Announcements as a Module.** Rejected: a Module has a Home tile, and Announcements should
  not have one.
- **Announcements as plain Notifications composed by staff.** Rejected: Notifications are
  settled and deleted after 90 days, while standing announcements (house rules, quiet hours)
  must stay readable.

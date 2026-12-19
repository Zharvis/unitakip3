# Notifications are an inbox record with push delivery, without email

Notifications are a Core capability that every Module uses (ADR 0003). A **Notification** is a
Core record for one User: the sending Module, its **Notification kind**, the parameters to
render it, a link into the Module, created and read times and an optional settle key. The
in-app inbox is the record of truth. Web Push is only one delivery of that record, so a denied,
expired or missing push subscription loses nothing. There is no email.

- **Channels.** Inbox and Web Push. Email would need a US-processed provider (Resend, Postmark)
  and a DPA for what would be the app's only outgoing mail, since sign-in is Google only. About
  55 daily users are covered by push and the inbox. Email can come later as one more delivery of
  the same record.
- **Audiences.** A Module names one User, all Staff, a Student's Student account, or the Student
  accounts of a Group's or Club's Members. The Core also uses all Student accounts, everyone, and
  a Facility's admins (for Users waiting for approval). The Core turns these into Users when it sends and
  skips anyone without access. Modules can't define new audiences.
- **Preferences.** Each Module declares its kinds with a push default in its manifest. Each User
  turns push on or off per kind. The inbox always receives every kind. Browser permission is
  per device and asked for from a tap. On iOS, push needs the Home Screen app, so the
  notification settings show an "Add to Home Screen" hint there and nowhere else.
- **Scheduling.** A Notification may have a future send time, and the Module may cancel it
  until then. One Supabase Cron job delivers due ones every few minutes, in `Europe/Berlin`
  time. Modules run no cron of their own.
- **Settling.** A Module can settle Notifications by key (e.g. a submission's id), so when one
  Staff member handles something, it stops counting as unread for the others.
- **Push content.** Written in the language stored on the device's subscription, which is
  updated when that device opens the app in another language. A push carries no personal data;
  it only says what kind of thing happened and links to it. The inbox renders in the UI's
  language from the stored kind and parameters.
- **Liveness.** The unread count is fetched on load and when the window regains focus. No
  Realtime for now.
- **Retention.** Notifications are deleted after 90 days, read or not, and are not part of
  History: the change that caused one is already audited.
- **First kinds.** Schedules: "Uni plan submission waiting" (all Staff, settled when it is
  confirmed or rejected) and "Uni plan submission confirmed/rejected" (the Student account).

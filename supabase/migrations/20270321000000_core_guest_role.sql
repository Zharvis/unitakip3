-- Add the `guest` role (#372, ADR 0021). A new enum value can't be used in the transaction that adds
-- it, so everything that names it is in the next migration.
alter type public.app_role add value if not exists 'guest' after 'student';

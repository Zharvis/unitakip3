-- Expand app_role with facility_admin and system_admin (ADR 0017).
-- Must live in its own transaction before any DDL/DML references the new enum values.

alter type public.app_role add value if not exists 'facility_admin';
alter type public.app_role add value if not exists 'system_admin';

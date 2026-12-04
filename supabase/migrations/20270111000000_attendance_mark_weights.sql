-- ─────────────────────────────────────────────────────────────
-- Mark weights (docs/CONTEXT.md, "Mark weight" and "Attendance rate"; ADR 0010; issue #194).
--
-- 1. roll_call_marks gains `weight`: how much the mark counts as present in the Attendance rate,
--    a whole percentage from 0 to 100 in steps of 5, or null for Not counted. New marks start Not
--    counted (no default).
-- 2. Present is 100 and absent 0, set once here without rewriting authorship or adding History
--    entries; excused and the existing custom marks stay Not counted. From then on a check keeps
--    present at 100 and absent at 0, whoever writes.
--
-- Writes go through the table's existing policies (admins only) and its write_audit_log trigger,
-- so a weight change shows in History with who made it and when. The rate itself is computed on
-- read (modules/attendance/rate.ts) with the weights as they are now.
-- ─────────────────────────────────────────────────────────────

-- 1.
alter table public.roll_call_marks
  add column weight smallint
    constraint roll_call_marks_weight_check check (weight between 0 and 100 and weight % 5 = 0);

comment on column public.roll_call_marks.weight is
  'Attendance: the Mark weight, a percentage in steps of 5 (0–100), or null for Not counted. Present is always 100, absent always 0.';

-- 2.
alter table public.roll_call_marks disable trigger set_authorship;
alter table public.roll_call_marks disable trigger write_audit_log;

update public.roll_call_marks set weight = 100 where key = 'present';
update public.roll_call_marks set weight = 0 where key = 'absent';

alter table public.roll_call_marks enable trigger set_authorship;
alter table public.roll_call_marks enable trigger write_audit_log;

alter table public.roll_call_marks
  add constraint roll_call_marks_fixed_weight check (
    -- `is not distinct from`: Not counted (null) must not slip through as an unknown.
    (key is distinct from 'present' or weight is not distinct from 100)
    and (key is distinct from 'absent' or weight is not distinct from 0)
  );

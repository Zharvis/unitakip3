-- Planned rounds (ADR 0018), part 1: the `planned` Duty plan status.
-- On its own migration because a new enum value can't be used in the transaction that adds it.

alter type public.duty_plan_status add value if not exists 'planned' after 'draft';

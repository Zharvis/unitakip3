-- Revoke direct EXECUTE from authenticated on internal Attendance helper public.can_read_roll_call(bigint).
-- Only security definer RPCs (roll_call_roster, copy_roll_call) call it; clients never invoke it directly.

revoke execute on function public.can_read_roll_call(bigint) from public, anon, authenticated;

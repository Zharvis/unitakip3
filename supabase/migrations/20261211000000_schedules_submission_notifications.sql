-- Automatically settle Schedules' `uni_plan_submission_waiting` Notifications in the database
-- whenever a pending Uni plan submission leaves `pending` (confirm, reject, manual withdraw,
-- replacement, or access-loss withdrawal) or is deleted while still pending (Student deletion).
-- No stale unread waiting Notification can survive regardless of how the submission ended.

create function public.settle_uni_plan_submission_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.settle_notifications('schedules', 'uni-plan-submission:' || old.id);
  return null;
end;
$$;

revoke execute on function public.settle_uni_plan_submission_notification()
  from public, anon, authenticated;

create trigger settle_uni_plan_submission_on_status_change
  after update of status on public.uni_plan_submissions
  for each row when (old.status = 'pending' and new.status <> 'pending')
  execute function public.settle_uni_plan_submission_notification();

create trigger settle_uni_plan_submission_on_delete
  after delete on public.uni_plan_submissions
  for each row when (old.status = 'pending')
  execute function public.settle_uni_plan_submission_notification();

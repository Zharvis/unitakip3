// Client-safe limits and display constants for Uni plan submissions. The commands in
// `uni-plan-submission.ts` send Notifications, so that module is server-only; client components
// import these from here.

/** Most entries a submission may have (as in submit_uni_plan()). */
export const MAX_SUBMISSION_ENTRIES = 100;

/** Longest reason staff can give when rejecting a submission (as in reject_uni_plan_submission()). */
export const MAX_REASON_LENGTH = 500;

/** Badge tone for each submission status. */
export const STATUS_TONE = { pending: "amber", confirmed: "blue", rejected: "red", withdrawn: "slate" } as const;

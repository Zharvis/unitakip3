export type DutyCodeTone = "default" | "unassigned" | "retired" | "selected";

const TONES: Record<DutyCodeTone, string> = {
  default: "bg-sunken text-ink-strong",
  unassigned: "bg-warn-soft text-warn",
  retired: "bg-sunken text-faint line-through",
  selected: "bg-pine text-on-pine",
};

/**
 * A Duty type's short code as a chip, the one style every Duties page uses for it (staff
 * readouts, Coverage, the picker, archived plans, Administration): a Sunken pill at 700, Warn
 * when nobody holds it, struck through once retired, solid Pine while picked or highlighted.
 */
export function DutyCode({ code, tone = "default" }: { code: string; tone?: DutyCodeTone }) {
  return (
    <span
      className={`inline-flex min-w-9 shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-xs leading-tight font-bold whitespace-nowrap ${TONES[tone]}`}
    >
      {code}
    </span>
  );
}

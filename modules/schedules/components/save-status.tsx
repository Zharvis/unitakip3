"use client";

// The plan editor pages' one save model: every change (an entry added, edited, resized or removed,
// the Travel time, pausing, clearing) goes to the server as soon as it is made, and the page header
// says so: "Saving…", then "Saved" (or "Not saved", with the error shown where the change was made).

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { Check, CircleAlert, LoaderCircle } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import type { ActionState } from "@/lib/action";
import { callAction } from "@/lib/call-action";
import { useI18n } from "@/lib/i18n/client";

type State = "idle" | "saving" | "saved" | "failed";
type Track = <T extends ActionState>(call: () => Promise<T>) => Promise<T>;
type Tracker = { state: State; track: Track; settled: (ok: boolean) => void };

const SaveContext = createContext<Tracker | null>(null);

export function SaveStatusProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>("idle");
  // Changes under way; "Saved" waits for the last of them.
  const running = useRef(0);
  const settled = useCallback((ok: boolean) => setState(ok ? "saved" : "failed"), []);
  const track = useCallback<Track>(async (call) => {
    running.current++;
    setState("saving");
    try {
      const res = await callAction(call);
      running.current--;
      if (res?.error) setState("failed");
      else if (running.current === 0) setState((s) => (s === "failed" ? s : "saved"));
      return res;
    } catch (e) {
      running.current--;
      throw e;
    }
  }, []);
  const value = useMemo(() => ({ state, track, settled }), [state, track, settled]);
  return <SaveContext value={value}>{children}</SaveContext>;
}

/**
 * Calls a change's Server Action (through `callAction`) and reports it to the page's save status.
 * Outside a SaveStatusProvider (the student's local draft) it only calls it.
 */
export function useSaveTracker(): Track {
  return useContext(SaveContext)?.track ?? callAction;
}

/** "Saving…" / "Saved" / "Not saved"; before the first change, that changes save by themselves. */
export function SaveStatus() {
  const { t } = useI18n();
  const state = useContext(SaveContext)?.state ?? "idle";
  const [icon, text] = {
    idle: [null, t("plan.autosave")],
    saving: [<LoaderCircle key="i" aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />, t("plan.saving")],
    saved: [<Check key="i" aria-hidden className="size-4 text-pine" />, t("plan.saved")],
    failed: [<CircleAlert key="i" aria-hidden className="size-4 text-danger" />, t("plan.notSaved")],
  }[state];
  return (
    <p role="status" className="inline-flex items-center gap-1.5 text-sm font-semibold text-mute">
      {icon}
      {text}
    </p>
  );
}

/** An ActionForm whose successful submit shows as "Saved" (pausing, clearing). */
export function SavingActionForm(props: React.ComponentProps<typeof ActionForm>) {
  const settled = useContext(SaveContext)?.settled;
  return (
    <ActionForm
      {...props}
      onSuccess={(state) => {
        settled?.(true);
        props.onSuccess?.(state);
      }}
    />
  );
}

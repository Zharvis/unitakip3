"use client";

import { createContext, use, useRef, useState } from "react";
import { Toast, type ToastState } from "@/components/toast";

type Say = (tone: ToastState["tone"], text: string, onUndo?: () => void) => void;

const SayContext = createContext<Say | null>(null);

/**
 * Holds one Toast for the controls inside it, for lists whose rows leave the page on their own
 * change (removing an Exception or a member): the row is gone once the page refreshes, the toast
 * and its Undo stay. Controls show it with `useToast()`.
 */
export function ToastHost({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const next = useRef(0);
  const [say] = useState(() => {
    const show: Say = (tone, text, onUndo) => setToast({ id: ++next.current, tone, text, onUndo });
    return show;
  });
  return (
    <SayContext value={say}>
      {children}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </SayContext>
  );
}

/** Shows a message (with Undo, given `onUndo`) in the nearest ToastHost. */
export function useToast(): Say {
  const say = use(SayContext);
  if (!say) throw new Error("useToast() needs a <ToastHost> around it");
  return say;
}

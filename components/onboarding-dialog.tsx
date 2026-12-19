"use client";

import { useEffect, useLayoutEffect, useState, useTransition } from "react";
import { ArrowUp } from "lucide-react";
import { callAction } from "@/lib/call-action";
import { useI18n } from "@/lib/i18n/client";
import { BREAKPOINT, matchesMedia } from "@/lib/device";
import type { Shell } from "@/lib/module-manifest";
import { tourStops, type TourLayout, type TourStop } from "@/lib/onboarding-tour";
import { finishOnboardingAction } from "@/app/[lang]/onboarding-actions";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogRoot, DialogTitle } from "@/components/ui/dialog";

/**
 * True once the page has loaded and the browser is idle, so once its streamed parts have hydrated.
 * The tour waits for that: as a modal it makes the rest of the page inert, and a part that hydrated
 * after would find an `inert` the server didn't render, which React reports as a hydration mismatch.
 */
function usePageSettled() {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    let cancel = () => {};
    const settle = () => {
      const done = () => setSettled(true);
      if (window.requestIdleCallback) {
        const id = window.requestIdleCallback(done, { timeout: 2000 });
        cancel = () => window.cancelIdleCallback(id);
      } else {
        const id = window.setTimeout(done, 200);
        cancel = () => window.clearTimeout(id);
      }
    };
    if (document.readyState === "complete") settle();
    else window.addEventListener("load", settle, { once: true });
    return () => {
      window.removeEventListener("load", settle);
      cancel();
    };
  }, []);
  return settled;
}
const dismissedUsers = new Set<string>();

/** Which of the shell's three layouts is showing (see AppShell). */
function currentLayout(): TourLayout {
  if (!matchesMedia(BREAKPOINT.md)) return "phone";
  const expanded = document.querySelector("[data-app-shell]")?.getAttribute("data-guide") === "expanded";
  return matchesMedia(BREAKPOINT.xl) && expanded ? "sidebar" : "rail";
}

type Spot = { stop: TourStop; rect: DOMRect };

/** The tour stops of this layout that are on screen, with where they are. */
function spotsFor(shell: Shell): Spot[] {
  return tourStops(shell, currentLayout()).flatMap((stop) => {
    const rect = document.querySelector(`[data-tour="${stop.target}"]`)?.getBoundingClientRect();
    return rect && rect.width > 0 && rect.height > 0 ? [{ stop, rect }] : [];
  });
}

const GAP = 14;
const EDGE = 12;
const CARD = 320;

/**
 * Where the card and its arrow go for a spotlighted rect: beside a tall target (the sidebar or
 * rail), otherwise below a target in the top half of the screen and above one in the bottom half.
 */
function placement(rect: DOMRect) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(CARD, vw - 2 * EDGE);
  const clampX = (x: number) => Math.min(Math.max(x, EDGE), vw - width - EDGE);

  if (rect.height > vh / 2) {
    const toRight = rect.left < vw / 2;
    const top = Math.min(Math.max(rect.top + 24, EDGE), vh - 220);
    return {
      card: { top, left: clampX(toRight ? rect.right + GAP + 18 : rect.left - GAP - 18 - width), width },
      arrow: { top: top + 8, left: toRight ? rect.right + 4 : rect.left - 28, rotate: toRight ? -90 : 90 },
    };
  }
  const below = rect.top + rect.height / 2 < vh / 2;
  const cx = rect.left + rect.width / 2;
  return {
    card: below
      ? { top: rect.bottom + GAP + 18, left: clampX(cx - width / 2), width }
      : { bottom: vh - rect.top + GAP + 18, left: clampX(cx - width / 2), width },
    arrow: { top: below ? rect.bottom + 4 : rect.top - 28, left: cx - 12, rotate: below ? 0 : 180 },
  };
}

/**
 * The onboarding dialog (see docs/CONTEXT.md, "Onboarding"): shown once, the first time an approved
 * User opens the app. It greets them, offers the language, then spotlights the important parts of
 * the shell one by one with an arrow. Finishing, skipping or Escape marks it done for good;
 * changing the language reloads the page, and the dialog comes back where it started.
 */
export function OnboardingDialog({ shell, name, userId }: { shell: Shell; name: string; userId?: string }) {
  const [open, setOpen] = useState(() => (userId ? !dismissedUsers.has(userId) : true));
  const [, startTransition] = useTransition();
  const finish = () => {
    if (userId) dismissedUsers.add(userId);
    setOpen(false);
    startTransition(async () => {
      await callAction(finishOnboardingAction);
    });
  };
  // Client only (it measures the shell's targets), once the page has settled.
  const settled = usePageSettled();
  if (!open || !settled) return null;
  return <Tour shell={shell} name={name} onDone={finish} />;
}

function Tour({ shell, name, onDone }: { shell: Shell; name: string; onDone: () => void }) {
  const { t } = useI18n();
  // 0 is the welcome; 1..n are the tour stops.
  const [step, setStep] = useState(0);
  const [spots, setSpots] = useState<Spot[]>([]);

  // Measured again at every step, before it paints: the shell may have moved since the tour opened
  // (the facility's name arriving above the search row, say).
  useLayoutEffect(() => {
    const measure = () => setSpots(spotsFor(shell));
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [shell, step]);

  const spot = step > 0 ? spots[step - 1] : undefined;
  const last = step >= spots.length;
  const next = () => (last ? onDone() : setStep(step + 1));
  const place = spot && placement(spot.rect);

  const title = spot ? t(`onboarding.stops.${spot.stop.stop}.title`) : t("onboarding.welcome.title", { name });
  const body = spot ? t(`onboarding.stops.${spot.stop.stop}.body`) : t("onboarding.welcome.body");

  return (
    <DialogRoot
      open
      // No light dismiss: a stray tap beside the card would skip the tour for good.
      closeOnOutsidePress={false}
      onOpenChange={(open) => {
        if (!open) onDone();
      }}
    >
      <DialogContent
        // Fills the viewport, transparent: the spotlight below does the dimming during the tour.
        className={`fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent ${
          spot ? "backdrop:bg-transparent" : "backdrop:bg-scrim"
        }`}
      >
        {spot && place && (
          <>
            <div
              aria-hidden
              className="pointer-events-none fixed rounded-2xl ring-2 ring-pine transition-all duration-300 ease-out motion-reduce:transition-none"
              style={{
                top: spot.rect.top - 6,
                left: spot.rect.left - 6,
                width: spot.rect.width + 12,
                height: spot.rect.height + 12,
                boxShadow: "0 0 0 100vmax var(--scrim)",
              }}
            />
            <ArrowUp
              aria-hidden
              className="pointer-events-none fixed size-6 animate-bounce rounded-full bg-pine p-1 text-on-pine shadow-[var(--shadow-lift)] motion-reduce:animate-none"
              style={{ top: place.arrow.top, left: place.arrow.left, rotate: `${place.arrow.rotate}deg` }}
            />
          </>
        )}
        <section
          className={`fixed flex flex-col gap-3 rounded-[var(--radius-room)] bg-surface p-5 shadow-[var(--shadow-lift)] ${
            place ? "" : "inset-x-4 top-1/2 mx-auto max-w-md -translate-y-1/2"
          }`}
          style={place?.card}
        >
          <DialogTitle render={<h1 />} className="text-lg font-bold text-ink-strong">
            {title}
          </DialogTitle>
          <p className="text-sm text-mute">{body}</p>
          {!spot && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-sunken px-3 py-2 text-sm">
              <span>{t("onboarding.welcome.language")}</span>
              <LanguageSwitcher />
            </div>
          )}
          <div className="mt-1 flex items-center gap-2">
            {spots.length > 0 && (
              <span className="text-xs font-semibold text-mute" aria-live="polite">
                {t("onboarding.progress", { step: step + 1, count: spots.length + 1 })}
              </span>
            )}
            <Button variant="ghost" onClick={onDone} className="ms-auto">
              {t("onboarding.skip")}
            </Button>
            <Button variant="primary" onClick={next} data-autofocus>
              {last ? t("onboarding.finish") : step === 0 ? t("onboarding.start") : t("onboarding.next")}
            </Button>
          </div>
        </section>
      </DialogContent>
    </DialogRoot>
  );
}

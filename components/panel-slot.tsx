import { Suspense } from "react";
import { PanelBoundary } from "@/components/panel-boundary";
import { Bone, Skeleton } from "@/components/skeleton";

/**
 * Where a Core page shows one Module's Panel (ADR 0011): the Panel loads in a boundary of its own,
 * and one that fails is replaced by the `failed` notice while the rest of the page keeps working.
 */
export function PanelSlot({ loading, failed, children }: { loading: string; failed: string; children: React.ReactNode }) {
  return (
    <PanelBoundary message={failed}>
      <Suspense
        fallback={
          <Skeleton
            label={loading}
            className="flex flex-col gap-3 rounded-[var(--radius-room)] bg-surface p-4 shadow-[var(--shadow-card)]"
          >
            <Bone className="h-3.5 w-40" />
            <Bone className="h-2.5 w-[55%]" />
            <Bone className="h-2.5 w-[40%]" />
          </Skeleton>
        }
      >
        {children}
      </Suspense>
    </PanelBoundary>
  );
}

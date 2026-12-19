"use client";

import { useRef, useState, useTransition } from "react";
import { ShieldCheck, ShieldOff, Trash2 } from "lucide-react";
import { callAction } from "@/lib/call-action";
import { Toast, type ToastState } from "@/components/toast";
import { Badge, Card, Empty } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n/client";
import type { SystemFacilityUser } from "@/lib/system";
import {
  deleteUnassignedPendingAction,
  demoteSystemAdminAction,
  promoteSystemAdminAction,
} from "./actions";

type ConfirmKind = "promote" | "demote" | "delete";

type PendingConfirm = {
  user: SystemFacilityUser;
  kind: ConfirmKind;
};

/**
 * `/system/admins` view: lists current `system_admin`s (demoting others; self and last global
 * `system_admin` guarded/disabled) and unassigned `pending` Users (`facility_id IS NULL`) with
 * promote to `system_admin` and permanent delete actions.
 */
export function SystemAdminsView({
  admins,
  unassignedPending,
  selfId,
}: {
  admins: SystemFacilityUser[];
  unassignedPending: SystemFacilityUser[];
  selfId: string;
}) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState<PendingConfirm | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pending, startTransition] = useTransition();
  const toastId = useRef(0);

  const say = (tone: ToastState["tone"], text: string) =>
    setToast({ id: ++toastId.current, tone, text });

  const displayName = (u: SystemFacilityUser) => u.fullName || u.email;

  const runAction = (user: SystemFacilityUser, kind: ConfirmKind) => {
    startTransition(async () => {
      const res = await callAction(() =>
        kind === "promote"
          ? promoteSystemAdminAction(user.id)
          : kind === "demote"
            ? demoteSystemAdminAction(user.id)
            : deleteUnassignedPendingAction(user.id),
      );
      if (res.error) {
        say("error", t.message(res.error));
        return;
      }
      const name = displayName(user);
      const messages: Record<ConfirmKind, string> = {
        promote: t("system.admins.promotedToast", { name }),
        demote: t("system.admins.demotedToast", { name }),
        delete: t("system.admins.deletedToast", { name }),
      };
      say("ok", messages[kind]);
    });
  };

  const confirmDialogProps = (item: PendingConfirm) => {
    const name = displayName(item.user);
    switch (item.kind) {
      case "promote":
        return {
          title: t("system.admins.confirmPromote", { name }),
          description: t("system.admins.confirmPromoteNote"),
          confirmLabel: t("system.admins.promote"),
          variant: "primary" as const,
        };
      case "demote":
        return {
          title: t("system.admins.confirmDemote", { name }),
          description: t("system.admins.confirmDemoteNote"),
          confirmLabel: t("system.admins.demote"),
          variant: "danger" as const,
        };
      case "delete":
        return {
          title: t("system.admins.confirmDeleteUser", { name }),
          description: t("system.admins.confirmDeleteUserNote"),
          confirmLabel: t("system.admins.deleteUser"),
          variant: "danger" as const,
        };
    }
  };

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Card title={t("system.admins.adminsHeading")}>
        <p className="mb-3 text-sm text-mute">{t("system.admins.adminsNote")}</p>
        <ul className="divide-y divide-line">
          {admins.map((admin) => {
            const name = displayName(admin);
            const isSelf = admin.id === selfId;
            const isLast = admins.length <= 1;
            const disabledReason = isSelf
              ? t("system.admins.cannotDemoteSelf")
              : isLast
                ? t("system.admins.cannotDemoteLast")
                : null;

            const isGuarded = disabledReason !== null;
            const demoteButton = (
              <Button
                variant="danger"
                disabled={pending && !isGuarded}
                aria-disabled={isGuarded || undefined}
                aria-label={t("system.admins.demoteFor", { name })}
                className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                onClick={() => {
                  if (pending || isGuarded) return;
                  setConfirming({ user: admin, kind: "demote" });
                }}
              >
                <ShieldOff aria-hidden />
                {t("system.admins.demote")}
              </Button>
            );

            return (
              <li key={admin.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-ink-strong">{name}</span>
                    <Badge tone="pine">{t("roles.system_admin")}</Badge>
                    {isSelf && <Badge tone="neutral">{t("admin.you")}</Badge>}
                  </div>
                  {admin.fullName && admin.email && (
                    <p className="truncate text-sm text-mute">{admin.email}</p>
                  )}
                </div>
                {disabledReason ? (
                  <Tip label={disabledReason} describe>
                    {demoteButton}
                  </Tip>
                ) : (
                  demoteButton
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      <Card title={t("system.admins.unassignedHeading")}>
        <p className="mb-3 text-sm text-mute">{t("system.admins.unassignedNote")}</p>
        {unassignedPending.length === 0 ? (
          <Empty>{t("system.admins.unassignedEmpty")}</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {unassignedPending.map((u) => {
              const name = displayName(u);
              return (
                <li key={u.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-ink-strong">{name}</span>
                      <Badge tone="warn">{t("roles.pending")}</Badge>
                    </div>
                    {u.fullName && u.email && (
                      <p className="truncate text-sm text-mute">{u.email}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      disabled={pending}
                      aria-label={t("system.admins.promoteFor", { name })}
                      onClick={() => setConfirming({ user: u, kind: "promote" })}
                    >
                      <ShieldCheck aria-hidden />
                      {t("system.admins.promote")}
                    </Button>
                    <Button
                      variant="danger"
                      disabled={pending}
                      aria-label={t("system.admins.deleteUserFor", { name })}
                      onClick={() => setConfirming({ user: u, kind: "delete" })}
                    >
                      <Trash2 aria-hidden />
                      {t("system.admins.deleteUser")}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {confirming && (
        <ConfirmDialog
          {...confirmDialogProps(confirming)}
          onConfirm={() => runAction(confirming.user, confirming.kind)}
          onClose={() => setConfirming(null)}
        />
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

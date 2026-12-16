"use client";

import { useRef, useState, useTransition } from "react";
import { ShieldCheck, ShieldOff, UserMinus } from "lucide-react";
import { Toast, type ToastState } from "@/components/toast";
import { Badge, Card, Empty, type BadgeTone } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { isFacilityAdminRole, type Role } from "@/lib/access";
import { useI18n } from "@/lib/i18n/client";
import type { FacilityUserAction, SystemFacilityUser } from "@/lib/system";
import { setFacilityUserRoleAction } from "./actions";

const ROLE_TONE: Record<Role, BadgeTone> = {
  pending: "warn",
  student: "neutral",
  staff: "neutral",
  admin: "pine",
  facility_admin: "pine",
  system_admin: "pine",
};

const displayRole = (role: Role): Role => (role === "admin" ? "facility_admin" : role);

type PendingConfirmation = {
  user: SystemFacilityUser;
  action: FacilityUserAction;
};

/**
 * Facility Users section in `/system/facilities/[id]`: lists ONLY name, email, and role (never
 * Student records, Student links, or operational data). Lets a System admin promote `pending`/`staff`
 * to `facility_admin`, demote `facility_admin` (even the sole admin for recovery), or remove a
 * `pending` User from the Facility.
 */
export function FacilityUsers({
  facilityId,
  facilityName,
  users,
}: {
  facilityId: number;
  facilityName: string;
  users: SystemFacilityUser[];
}) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState<PendingConfirmation | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pending, startTransition] = useTransition();
  const toastId = useRef(0);

  const say = (tone: ToastState["tone"], text: string) =>
    setToast({ id: ++toastId.current, tone, text });

  const displayName = (u: SystemFacilityUser) => u.fullName || u.email;

  const runAction = (user: SystemFacilityUser, action: FacilityUserAction) => {
    startTransition(async () => {
      const res = await setFacilityUserRoleAction(facilityId, user.id, action);
      if (res.error) {
        say("error", t.message(res.error));
        return;
      }
      const name = displayName(user);
      const toastKeys: Record<FacilityUserAction, string> = {
        promote_admin: t("system.facilityUsers.promotedAdminToast", { name }),
        demote_to_staff: t("system.facilityUsers.demotedToStaffToast", { name }),
        demote_to_pending: t("system.facilityUsers.demotedToPendingToast", { name }),
        remove_pending: t("system.facilityUsers.removedToast", { name }),
      };
      say("ok", toastKeys[action]);
    });
  };

  const confirmDialogProps = (item: PendingConfirmation) => {
    const name = displayName(item.user);
    switch (item.action) {
      case "promote_admin":
        return {
          title: t("system.facilityUsers.confirmPromoteAdmin", { name }),
          description: t("system.facilityUsers.confirmPromoteAdminNote", { facility: facilityName }),
          confirmLabel: t("system.facilityUsers.promoteAdmin"),
          variant: "primary" as const,
        };
      case "demote_to_staff":
        return {
          title: t("system.facilityUsers.confirmDemoteToStaff", { name }),
          description: t("system.facilityUsers.confirmDemoteToStaffNote", { facility: facilityName }),
          confirmLabel: t("system.facilityUsers.demoteToStaff"),
          variant: "danger" as const,
        };
      case "demote_to_pending":
        return {
          title: t("system.facilityUsers.confirmDemoteToPending", { name }),
          description: t("system.facilityUsers.confirmDemoteToPendingNote", { facility: facilityName }),
          confirmLabel: t("system.facilityUsers.demoteToPending"),
          variant: "danger" as const,
        };
      case "remove_pending":
        return {
          title: t("system.facilityUsers.confirmRemovePending", { name, facility: facilityName }),
          description: t("system.facilityUsers.confirmRemovePendingNote"),
          confirmLabel: t("system.facilityUsers.removePending"),
          variant: "danger" as const,
        };
    }
  };

  return (
    <>
      <Card title={t("system.facilityUsers.title")}>
        <p className="mb-3 text-sm text-mute">{t("system.facilityUsers.note")}</p>
        {users.length === 0 ? (
          <Empty>{t("system.facilityUsers.empty")}</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {users.map((u) => {
              const name = displayName(u);
              const shownRole = displayRole(u.role);
              return (
                <li key={u.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-ink-strong">{name}</span>
                      <Badge tone={ROLE_TONE[u.role]}>{t(`roles.${shownRole}`)}</Badge>
                    </div>
                    {u.fullName && u.email && (
                      <p className="truncate text-sm text-mute">{u.email}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(u.role === "pending" || u.role === "staff") && (
                      <Button
                        variant="secondary"
                        disabled={pending}
                        aria-label={t("system.facilityUsers.promoteAdminFor", { name })}
                        onClick={() => setConfirming({ user: u, action: "promote_admin" })}
                      >
                        <ShieldCheck aria-hidden />
                        {t("system.facilityUsers.promoteAdmin")}
                      </Button>
                    )}
                    {u.role === "pending" && (
                      <Button
                        variant="danger"
                        disabled={pending}
                        aria-label={t("system.facilityUsers.removePendingFor", { name })}
                        onClick={() => setConfirming({ user: u, action: "remove_pending" })}
                      >
                        <UserMinus aria-hidden />
                        {t("system.facilityUsers.removePending")}
                      </Button>
                    )}
                    {isFacilityAdminRole(u.role) && (
                      <>
                        <Button
                          variant="secondary"
                          disabled={pending}
                          aria-label={t("system.facilityUsers.demoteToStaffFor", { name })}
                          onClick={() => setConfirming({ user: u, action: "demote_to_staff" })}
                        >
                          <ShieldOff aria-hidden />
                          {t("system.facilityUsers.demoteToStaff")}
                        </Button>
                        <Button
                          variant="danger"
                          disabled={pending}
                          aria-label={t("system.facilityUsers.demoteToPendingFor", { name })}
                          onClick={() => setConfirming({ user: u, action: "demote_to_pending" })}
                        >
                          {t("system.facilityUsers.demoteToPending")}
                        </Button>
                      </>
                    )}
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
          onConfirm={() => runAction(confirming.user, confirming.action)}
          onClose={() => setConfirming(null)}
        />
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}

"use client";

import { cn } from "cn";
import {
  KeyRound,
  Lock,
  Plus,
  Search,
  ShieldBan,
  ShieldCheck,
  UserCog,
  X,
} from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { RestrictedAccessCard } from "@/components/admin/restricted-access-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAdminSystem } from "@/context/admin-system-context";
import { useAuth } from "@/context/auth-context";
import {
  hasAdminAreaPermission,
  isSuperAdmin,
  STAFF_ROLE_LIST,
  STAFF_ROLE_META,
} from "@/lib/commerce-rules";
import { formatDate } from "@/lib/format";
import type { StaffRole, UserProfile } from "@/types/commerce";

type AccessTier =
  | "Full"
  | "Scoped"
  | "Read Only"
  | "Masked PII"
  | "No Access";

interface MatrixDomain {
  key: string;
  label: string;
  resolve: (role: StaffRole) => AccessTier;
}

const RBAC_MATRIX_DOMAINS: MatrixDomain[] = [
  {
    key: "catalog",
    label: "Catalog",
    resolve: (role) => {
      if (role === "super_admin" || role === "store_manager" || role === "catalog") {
        return "Full";
      }
      return hasAdminAreaPermission(role, "catalog") ? "Read Only" : "No Access";
    },
  },
  {
    key: "inventory",
    label: "Inventory",
    resolve: (role) => {
      if (role === "super_admin" || role === "store_manager" || role === "inventory") {
        return "Full";
      }
      return hasAdminAreaPermission(role, "inventory") ? "Read Only" : "No Access";
    },
  },
  {
    key: "orders",
    label: "Orders",
    resolve: (role) => {
      if (role === "super_admin" || role === "store_manager") return "Full";
      if (role === "fulfillment" || role === "support") return "Scoped";
      if (role === "analyst") return "Masked PII";
      return hasAdminAreaPermission(role, "orders") ? "Read Only" : "No Access";
    },
  },
  {
    key: "shipments",
    label: "Shipments",
    resolve: (role) => {
      if (role === "super_admin" || role === "store_manager" || role === "fulfillment") {
        return "Full";
      }
      return hasAdminAreaPermission(role, "fulfillment") ? "Read Only" : "No Access";
    },
  },
  {
    key: "returns",
    label: "Returns / Refunds",
    resolve: (role) => {
      if (role === "super_admin" || role === "store_manager") return "Full";
      if (role === "fulfillment" || role === "support") return "Scoped";
      return "No Access";
    },
  },
  {
    key: "customers",
    label: "Customers",
    resolve: (role) => {
      if (role === "super_admin" || role === "store_manager" || role === "support") {
        return "Full";
      }
      if (role === "analyst") return "Masked PII";
      return "No Access";
    },
  },
  {
    key: "support",
    label: "Support",
    resolve: (role) => {
      if (role === "super_admin" || role === "store_manager" || role === "support") {
        return "Full";
      }
      return hasAdminAreaPermission(role, "support") ? "Read Only" : "No Access";
    },
  },
  {
    key: "cms",
    label: "CMS",
    resolve: (role) => {
      if (role === "super_admin" || role === "store_manager" || role === "catalog") {
        return "Full";
      }
      return "No Access";
    },
  },
  {
    key: "reports",
    label: "Reports",
    resolve: (role) => {
      if (role === "super_admin" || role === "store_manager") return "Full";
      if (role === "analyst") return "Masked PII";
      if (hasAdminAreaPermission(role, "analytics")) return "Read Only";
      return "No Access";
    },
  },
  {
    key: "audit",
    label: "Audit Logs",
    resolve: (role) =>
      hasAdminAreaPermission(role, "audit_logs") ? "Read Only" : "No Access",
  },
  {
    key: "staff_settings",
    label: "Staff & Settings",
    resolve: (role) => (role === "super_admin" ? "Full" : "No Access"),
  },
  {
    key: "ai_prompts",
    label: "AI Prompts",
    resolve: (role) => {
      if (role === "super_admin") return "Full";
      return hasAdminAreaPermission(role, "ai_usage") ? "Read Only" : "No Access";
    },
  },
];

const TIER_BADGE_CLASSES: Record<AccessTier, string> = {
  Full: "border-emerald-200 bg-emerald-50 text-emerald-700",
  Scoped: "border-indigo-200 bg-indigo-50 text-indigo-700",
  "Read Only": "border-sky-200 bg-sky-50 text-sky-700",
  "Masked PII": "border-amber-200 bg-amber-50 text-amber-800",
  "No Access": "border-zinc-200 bg-zinc-50 text-zinc-400",
};

export function StaffSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-10 w-80 rounded-lg" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

export function StaffClient() {
  const { currentUser } = useAuth();
  const {
    staffUsers,
    inviteStaff,
    updateStaffRole,
    toggleStaffStatus,
    resetStaffMfa,
  } = useAdminSystem();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [roleFilter, setRoleFilter] = React.useState("all");

  // Invite Staff Dialog
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [invFirst, setInvFirst] = React.useState("");
  const [invLast, setInvLast] = React.useState("");
  const [invEmail, setInvEmail] = React.useState("");
  const [invRole, setInvRole] = React.useState<StaffRole>("support");

  // Change Role Dialog
  const [roleTarget, setRoleTarget] = React.useState<UserProfile | null>(null);
  const [nextRole, setNextRole] = React.useState<StaffRole>("support");

  const activeRole = currentUser?.staffRole;

  const activeSuperAdminCount = React.useMemo(
    () =>
      staffUsers.filter(
        (u) => u.staffRole === "super_admin" && u.status === "active"
      ).length,
    [staffUsers]
  );

  const activeStaffCount = React.useMemo(
    () => staffUsers.filter((u) => u.status === "active").length,
    [staffUsers]
  );

  const filteredStaff = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staffUsers.filter((staff) => {
      if (roleFilter !== "all" && staff.staffRole !== roleFilter) return false;
      if (q) {
        const haystack =
          `${staff.fullName} ${staff.email} ${staff.staffRole ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [staffUsers, roleFilter, searchQuery]);

  if (!isSuperAdmin(activeRole)) {
    return (
      <RestrictedAccessCard
        role={activeRole}
        areaName="Staff & Roles"
        title="Super Admin Access Required"
        description="Managing staff accounts, RBAC role assignments, MFA resets, and system governance is strictly restricted to Super Admin accounts."
      />
    );
  }

  const actor = {
    actorId: currentUser?.id,
    actorName: currentUser?.fullName ?? "Super Admin",
    actorRole: activeRole ?? ("super_admin" as StaffRole),
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await inviteStaff({
      firstName: invFirst,
      lastName: invLast,
      email: invEmail,
      role: invRole,
      actorId: actor.actorId,
      actorName: actor.actorName,
      actorRole: activeRole ?? "super_admin",
    });
    if (res.ok) {
      toast.success(
        `Invited ${res.data.fullName} as ${STAFF_ROLE_META[invRole].label}`,
        {
          description: res.data.temporaryPassword
            ? `Temporary password: ${res.data.temporaryPassword}`
            : "TOTP MFA setup will be enforced on first sign-in.",
        }
      );
      setInvFirst("");
      setInvLast("");
      setInvEmail("");
      setInviteOpen(false);
    } else {
      toast.error(res.error);
    }
  };

  const handleRoleUpdateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleTarget) return;
    const res = await updateStaffRole(roleTarget.id, nextRole, actor);
    if (res.ok) {
      toast.success(
        `Updated ${roleTarget.fullName}'s role to ${STAFF_ROLE_META[nextRole].label}`
      );
      setRoleTarget(null);
    } else {
      toast.error(res.error);
    }
  };

  const handleToggleStatus = async (staff: UserProfile) => {
    const nextStatus = staff.status === "suspended" ? "active" : "suspended";
    const res = await toggleStaffStatus(staff.id, nextStatus, actor);
    if (res.ok) {
      toast.success(
        nextStatus === "suspended"
          ? `Suspended ${staff.fullName}`
          : `Activated ${staff.fullName}`
      );
    } else {
      toast.error(res.error);
    }
  };

  const handleResetMfa = async (staff: UserProfile) => {
    const res = await resetStaffMfa(staff.id, actor);
    if (res.ok) {
      toast.success(`Reset TOTP MFA for ${staff.fullName}`, {
        description: "Setup required on next authenticator login.",
      });
    } else {
      toast.error(res.error);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Staff &amp; Roles
          </h1>
          <p className="text-sm text-zinc-600">
            <strong className="font-mono text-zinc-900">
              {activeStaffCount}
            </strong>{" "}
            active staff accounts across 7 RBAC permission roles.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => setInviteOpen(true)}
          className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
        >
          <Plus className="size-3.5" />
          <span>Invite Staff Member</span>
        </Button>
      </div>

      {/* 2 Tabs */}
      <Tabs defaultValue="directory" className="space-y-6">
        <TabsList className="h-auto flex-wrap rounded-xl border border-zinc-200 bg-white p-1.5 shadow-sm">
          <TabsTrigger
            value="directory"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Staff Directory ({staffUsers.length})
          </TabsTrigger>
          <TabsTrigger
            value="matrix"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            RBAC Permissions Matrix
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Staff Directory */}
        <TabsContent value="directory" className="space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm md:grid-cols-12">
            <div className="relative md:col-span-8">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search staff name, email, or role..."
                className="h-9 pl-9 pr-8 text-sm"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear staff search"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            <div className="md:col-span-4">
              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger className="h-9 w-full bg-white text-xs">
                  <SelectValue placeholder="All Roles" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All 7 RBAC Roles</SelectItem>
                  {STAFF_ROLE_LIST.map((r) => (
                    <SelectItem key={r.role} value={r.role}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-zinc-200 bg-zinc-50/70 hover:bg-zinc-50/70">
                    <TableHead className="px-5 text-xs font-semibold text-zinc-600">
                      Staff Member
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Email
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Role
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      MFA Status
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Account Status
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Last Sign-In
                    </TableHead>
                    <TableHead className="px-5 text-right text-xs font-semibold text-zinc-600">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredStaff.map((staff) => {
                    const role = staff.staffRole ?? "support";
                    const roleMeta = STAFF_ROLE_META[role];
                    const isLastActiveSuperAdmin =
                      role === "super_admin" &&
                      staff.status === "active" &&
                      activeSuperAdminCount <= 1;

                    return (
                      <TableRow
                        key={staff.id}
                        className="border-zinc-200 text-[13px]"
                      >
                        <TableCell className="px-5 font-medium text-zinc-900">
                          {staff.fullName}
                        </TableCell>
                        <TableCell className="text-xs text-zinc-600">
                          {staff.email}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[11px] font-medium",
                              roleMeta.badgeClass
                            )}
                          >
                            {roleMeta.label}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {staff.mfaEnabled ? (
                            <Badge className="border border-emerald-200 bg-emerald-50 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50">
                              <ShieldCheck className="size-3" />
                              <span>Verified</span>
                            </Badge>
                          ) : (
                            <Badge className="border border-amber-200 bg-amber-50 text-[11px] font-medium text-amber-800 hover:bg-amber-50">
                              <Lock className="size-3" />
                              <span>Setup Required</span>
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={staff.status} />
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-zinc-600">
                          {staff.lastLoginAt
                            ? formatDate(staff.lastLoginAt)
                            : "Never"}
                        </TableCell>
                        <TableCell className="px-5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={isLastActiveSuperAdmin}
                              title={
                                isLastActiveSuperAdmin
                                  ? "Cannot demote the final active Super Admin"
                                  : "Change staff role"
                              }
                              onClick={() => {
                                setRoleTarget(staff);
                                setNextRole(role);
                              }}
                              className="border-zinc-200 text-xs"
                            >
                              <UserCog className="size-3" />
                              <span>Change Role</span>
                            </Button>

                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => handleResetMfa(staff)}
                              className="border-zinc-200 text-xs"
                            >
                              <KeyRound className="size-3" />
                              <span>Reset MFA</span>
                            </Button>

                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={isLastActiveSuperAdmin}
                              title={
                                isLastActiveSuperAdmin
                                  ? "Cannot suspend the final active Super Admin"
                                  : undefined
                              }
                              onClick={() => handleToggleStatus(staff)}
                              className={
                                staff.status === "suspended"
                                  ? "border-emerald-200 text-xs text-emerald-700 hover:bg-emerald-50"
                                  : "border-rose-200 text-xs text-rose-700 hover:bg-rose-50"
                              }
                            >
                              <ShieldBan className="size-3" />
                              <span>
                                {staff.status === "suspended"
                                  ? "Reactivate"
                                  : "Suspend"}
                              </span>
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        {/* Tab 2: RBAC Permissions Matrix */}
        <TabsContent value="matrix">
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="border-b border-zinc-200 px-6 py-4">
              <h2 className="text-base font-semibold text-zinc-900">
                RBAC Permissions Reference Matrix
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Live authorization capabilities derived from{" "}
                <span className="font-mono">ROLE_PERMISSIONS</span> across all
                7 staff roles.
              </p>
            </div>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-zinc-200 bg-zinc-50/70">
                    <TableHead className="px-5 text-xs font-semibold text-zinc-700">
                      Portal Domain
                    </TableHead>
                    {STAFF_ROLE_LIST.map((r) => (
                      <TableHead
                        key={r.role}
                        className="text-center text-xs font-semibold text-zinc-700"
                      >
                        {r.label.replace(" (Read-Only)", "")}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {RBAC_MATRIX_DOMAINS.map((domain) => (
                    <TableRow key={domain.key} className="border-zinc-200">
                      <TableCell className="px-5 text-xs font-semibold text-zinc-900">
                        {domain.label}
                      </TableCell>
                      {STAFF_ROLE_LIST.map((r) => {
                        const tier = domain.resolve(r.role);
                        return (
                          <TableCell key={r.role} className="text-center">
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[10px] font-medium",
                                TIER_BADGE_CLASSES[tier]
                              )}
                            >
                              {tier}
                            </Badge>
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* Invite Staff Dialog */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="p-6 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              Invite Staff Member
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              New staff accounts begin in <strong>Invited</strong> status and
              require 6-digit TOTP MFA setup on first login.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleInviteSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  First Name <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={invFirst}
                  onChange={(e) => setInvFirst(e.target.value)}
                  placeholder="Elena"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Last Name <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={invLast}
                  onChange={(e) => setInvLast(e.target.value)}
                  placeholder="Morales"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Staff Email <span className="text-rose-600">*</span>
              </label>
              <Input
                type="email"
                value={invEmail}
                onChange={(e) => setInvEmail(e.target.value)}
                placeholder="name@shopmate.com"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Assigned Role <span className="text-rose-600">*</span>
              </label>
              <Select
                value={invRole}
                onValueChange={(v) => setInvRole(v as StaffRole)}
              >
                <SelectTrigger className="w-full bg-white text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STAFF_ROLE_LIST.map((r) => (
                    <SelectItem key={r.role} value={r.role}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setInviteOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                Send Staff Invite
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Change Role Dialog */}
      <Dialog
        open={Boolean(roleTarget)}
        onOpenChange={(open) => {
          if (!open) setRoleTarget(null);
        }}
      >
        <DialogContent className="p-6 sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              Change Staff Role
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Update permissions for{" "}
              <strong className="text-zinc-900">{roleTarget?.fullName}</strong>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRoleUpdateSubmit} className="space-y-4">
            <Select
              value={nextRole}
              onValueChange={(v) => setNextRole(v as StaffRole)}
            >
              <SelectTrigger className="w-full bg-white text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STAFF_ROLE_LIST.map((r) => (
                  <SelectItem key={r.role} value={r.role}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRoleTarget(null)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                Save Role
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

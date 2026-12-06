"use client";

import { cn } from "cn";
import { Code2, Download, Lock, Search, X } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { RestrictedAccessCard } from "@/components/admin/restricted-access-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { useAdminSystem } from "@/context/admin-system-context";
import { useAuth } from "@/context/auth-context";
import { apiGet, getErrorMessage, IS_API_MODE } from "@/lib/api-client";
import {
  canViewAuditLogs,
  STAFF_ROLE_LIST,
  STAFF_ROLE_META,
} from "@/lib/commerce-rules";
import type { AuditLog } from "@/types/commerce";

const RESOURCE_TYPE_OPTIONS = [
  { value: "all", label: "All Resources" },
  { value: "order", label: "Order & Shipment" },
  { value: "return", label: "Return / RMA" },
  { value: "inventory", label: "Inventory" },
  { value: "product", label: "Product & Review" },
  { value: "customer", label: "Customer" },
  { value: "ticket", label: "Support Ticket" },
  { value: "staff", label: "Staff & Roles" },
  { value: "settings", label: "Store Settings" },
  { value: "report", label: "Report Export" },
];

function matchesResourceBucket(entityType: string, bucket: string): boolean {
  if (bucket === "all") return true;
  const norm = entityType.toLowerCase();
  switch (bucket) {
    case "order":
      return norm === "order" || norm === "shipment";
    case "return":
      return norm === "return" || norm === "returnrequest";
    case "inventory":
      return norm === "inventory" || norm === "inventorylevel";
    case "product":
      return norm === "product" || norm === "review";
    case "customer":
      return norm === "customer";
    case "ticket":
      return norm === "ticket" || norm === "supportticket";
    case "staff":
      return norm === "staff" || norm === "userprofile";
    case "settings":
      return norm === "settings";
    case "report":
      return norm === "report";
    default:
      return norm === bucket;
  }
}

function escapeCsvCell(val: string): string {
  if (/[",\n]/.test(val)) return `"${val.replace(/"/g, '""')}"`;
  return val;
}

export function AuditLogsSkeleton() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-14 w-full rounded-xl" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

export function AuditLogsClient() {
  const { currentUser } = useAuth();
  const { auditLogs } = useAdminSystem();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [resourceFilter, setResourceFilter] = React.useState("all");
  const [actorRoleFilter, setActorRoleFilter] = React.useState("all");
  const [inspectLog, setInspectLog] = React.useState<AuditLog | null>(null);

  const activeRole = currentUser?.staffRole;
  const canView = canViewAuditLogs(activeRole);

  const filteredLogs = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (!matchesResourceBucket(log.entityType, resourceFilter)) {
        return false;
      }
      if (actorRoleFilter !== "all" && log.actorRole !== actorRoleFilter) {
        return false;
      }
      if (q) {
        const haystack =
          `${log.actorName} ${log.entityId} ${log.entityType} ${log.action} ${log.summary}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [auditLogs, resourceFilter, actorRoleFilter, searchQuery]);

  if (!canView) {
    return <RestrictedAccessCard role={activeRole} areaName="Audit Logs" />;
  }

  const handleExportCsv = async () => {
    let csvContent: string;
    if (IS_API_MODE) {
      try {
        const qs = new URLSearchParams();
        if (searchQuery.trim()) qs.set("q", searchQuery.trim());
        if (resourceFilter !== "all") qs.set("resource_type", resourceFilter);
        if (actorRoleFilter !== "all") qs.set("actor_role", actorRoleFilter);
        csvContent = await apiGet<string>(
          `/v1/admin/audit-logs/export.csv?${qs.toString()}`,
          { realm: "admin", responseType: "text" }
        );
      } catch (err) {
        toast.error(getErrorMessage(err, "Unable to export audit logs CSV."));
        return;
      }
    } else {
      const lines = [
        ["Timestamp (UTC)", "Actor", "Role", "Action", "Resource Type", "Resource ID", "Summary"].join(","),
        ...filteredLogs.map((log) =>
          [
            log.createdAt,
            log.actorName,
            log.actorRole,
            log.action,
            log.entityType,
            log.entityId,
            log.summary,
          ]
            .map(escapeCsvCell)
            .join(",")
        ),
      ];
      csvContent = lines.join("\n");
    }

    const blob = new Blob([csvContent], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `shopmate-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported audit log records`);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
              Audit Logs
            </h1>
            <Badge
              variant="outline"
              className="border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-700"
            >
              <Lock className="size-3" />
              <span>Append-Only Ledger</span>
            </Badge>
          </div>
          <p className="text-sm text-zinc-600">
            Immutable operational and security trail across staff actions,
            governance updates, and system exports.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleExportCsv}
          className="h-9 border-zinc-200 text-xs text-zinc-700"
        >
          <Download className="size-3.5" />
          <span>Export Filtered CSV</span>
        </Button>
      </div>

      {/* h-9 Filter Toolbar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm md:grid-cols-12">
        <div className="relative md:col-span-6">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search actor name, resource ID, or summary..."
            className="h-9 pl-9 pr-8 text-sm"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear audit search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        <div className="md:col-span-3">
          <Select value={resourceFilter} onValueChange={setResourceFilter}>
            <SelectTrigger className="h-9 w-full bg-white text-xs">
              <SelectValue placeholder="Resource Type" />
            </SelectTrigger>
            <SelectContent>
              {RESOURCE_TYPE_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="md:col-span-3">
          <Select value={actorRoleFilter} onValueChange={setActorRoleFilter}>
            <SelectTrigger className="h-9 w-full bg-white text-xs">
              <SelectValue placeholder="Actor Role" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Actor Roles</SelectItem>
              {STAFF_ROLE_LIST.map((r) => (
                <SelectItem key={r.role} value={r.role}>
                  {r.label}
                </SelectItem>
              ))}
              <SelectItem value="system">System</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-zinc-200 bg-zinc-50/70 hover:bg-zinc-50/70">
                <TableHead className="px-5 text-xs font-semibold text-zinc-600">
                  UTC Timestamp
                </TableHead>
                <TableHead className="text-xs font-semibold text-zinc-600">
                  Actor &amp; Role
                </TableHead>
                <TableHead className="text-xs font-semibold text-zinc-600">
                  Action
                </TableHead>
                <TableHead className="text-xs font-semibold text-zinc-600">
                  Resource
                </TableHead>
                <TableHead className="text-xs font-semibold text-zinc-600">
                  Summary
                </TableHead>
                <TableHead className="px-5 text-right text-xs font-semibold text-zinc-600">
                  Payload
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredLogs.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-12 text-center text-sm text-zinc-500"
                  >
                    No audit log entries match your filters.
                  </TableCell>
                </TableRow>
              ) : (
                filteredLogs.map((log) => {
                  const roleMeta =
                    log.actorRole === "system"
                      ? null
                      : STAFF_ROLE_META[log.actorRole];
                  return (
                    <TableRow
                      key={log.id}
                      className="border-zinc-200 text-[13px]"
                    >
                      <TableCell className="whitespace-nowrap px-5 font-mono text-xs text-zinc-600">
                        {log.createdAt.replace("T", " ").slice(0, 19)}Z
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-zinc-900">
                            {log.actorName}
                          </span>
                          <Badge
                            variant="outline"
                            className={cn(
                              "px-1.5 py-0 text-[10px]",
                              roleMeta
                                ? roleMeta.badgeClass
                                : "border-zinc-200 bg-zinc-50 text-zinc-600"
                            )}
                          >
                            {roleMeta?.label ?? "System"}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-800">
                          {log.action}
                        </span>
                      </TableCell>
                      <TableCell>
                        <p className="text-xs text-zinc-500">
                          {log.entityType}
                        </p>
                        <p className="font-mono text-[11px] font-semibold text-zinc-800">
                          {log.entityId}
                        </p>
                      </TableCell>
                      <TableCell className="max-w-sm text-xs text-zinc-700">
                        {log.summary}
                      </TableCell>
                      <TableCell className="px-5 text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => setInspectLog(log)}
                          className="border-zinc-200 text-xs text-zinc-700"
                        >
                          <Code2 className="size-3" />
                          <span>Inspect</span>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Inspect Payload Dialog */}
      <Dialog
        open={Boolean(inspectLog)}
        onOpenChange={(open) => {
          if (!open) setInspectLog(null);
        }}
      >
        <DialogContent className="p-6 sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              Audit Event Payload
            </DialogTitle>
            <DialogDescription className="font-mono text-xs text-zinc-500">
              {inspectLog?.id} · {inspectLog?.action}
            </DialogDescription>
          </DialogHeader>

          <pre className="max-h-96 overflow-auto rounded-lg border border-zinc-200 bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-zinc-100">
            {inspectLog ? JSON.stringify(inspectLog, null, 2) : ""}
          </pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}

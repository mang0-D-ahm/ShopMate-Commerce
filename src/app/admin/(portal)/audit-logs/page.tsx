import type { Metadata } from "next";
import * as React from "react";
import {
  AuditLogsClient,
  AuditLogsSkeleton,
} from "@/components/admin/audit-logs-client";

export const metadata: Metadata = {
  title: "Audit Logs | ShopMate Admin",
  description:
    "Inspect immutable system governance, staff, settings, and operations audit records.",
};

export default function AdminAuditLogsPage() {
  return (
    <React.Suspense fallback={<AuditLogsSkeleton />}>
      <AuditLogsClient />
    </React.Suspense>
  );
}

import * as React from "react";
import {
  AdminShell,
  AdminShellSkeleton,
} from "@/components/admin/admin-shell";

export const instant = false;

export default function AdminPortalLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <React.Suspense fallback={<AdminShellSkeleton />}>
      <AdminShell>{children}</AdminShell>
    </React.Suspense>
  );
}

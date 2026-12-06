import type { Metadata } from "next";
import * as React from "react";
import { StaffClient, StaffSkeleton } from "@/components/admin/staff-client";

export const metadata: Metadata = {
  title: "Staff & Roles | ShopMate Admin",
  description:
    "Invite staff members, enforce MFA resets, manage role assignments, and review the RBAC matrix.",
};

export default function AdminStaffPage() {
  return (
    <React.Suspense fallback={<StaffSkeleton />}>
      <StaffClient />
    </React.Suspense>
  );
}

import type { Metadata } from "next";
import * as React from "react";
import {
  CustomersListClient,
  CustomersListSkeleton,
} from "@/components/admin/customers-list-client";

export const metadata: Metadata = {
  title: "Customers | ShopMate Admin",
  description:
    "View customer directory, lifetime spend, order history, and account statuses.",
};

export default function AdminCustomersPage() {
  return (
    <React.Suspense fallback={<CustomersListSkeleton />}>
      <CustomersListClient />
    </React.Suspense>
  );
}

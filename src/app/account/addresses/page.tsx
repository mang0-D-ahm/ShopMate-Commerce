import type { Metadata } from "next";
import * as React from "react";
import {
  AddressesClient,
  AddressesSkeleton,
} from "@/components/account/addresses-client";

export const metadata: Metadata = {
  title: "Shipping Addresses | ShopMate Commerce",
  description:
    "Add, edit, and manage your saved US shipping addresses across all 50 states and DC.",
};

export default function AccountAddressesPage() {
  return (
    <React.Suspense fallback={<AddressesSkeleton />}>
      <AddressesClient />
    </React.Suspense>
  );
}

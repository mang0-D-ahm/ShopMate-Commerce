import type { Metadata } from "next";
import * as React from "react";
import {
  SettingsClient,
  SettingsSkeleton,
} from "@/components/admin/settings-client";

export const metadata: Metadata = {
  title: "Store Settings | ShopMate Admin",
  description:
    "Configure general storefront settings, simulated checkout policy, US shipping methods, and security controls.",
};

export default function AdminSettingsPage() {
  return (
    <React.Suspense fallback={<SettingsSkeleton />}>
      <SettingsClient />
    </React.Suspense>
  );
}

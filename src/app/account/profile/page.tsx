import type { Metadata } from "next";
import * as React from "react";
import {
  ProfileClient,
  ProfileSkeleton,
} from "@/components/account/profile-client";

export const metadata: Metadata = {
  title: "Profile & Privacy | ShopMate Commerce",
  description:
    "Manage your personal details, password security, notification preferences, and US CCPA/CPRA data privacy controls.",
};

export default function AccountProfilePage() {
  return (
    <React.Suspense fallback={<ProfileSkeleton />}>
      <ProfileClient />
    </React.Suspense>
  );
}

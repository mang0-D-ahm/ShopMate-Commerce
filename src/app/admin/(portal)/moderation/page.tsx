import type { Metadata } from "next";
import * as React from "react";
import {
  ModerationClient,
  ModerationSkeleton,
} from "@/components/admin/moderation-client";

export const metadata: Metadata = {
  title: "Reviews & Q&A Moderation | ShopMate Admin",
  description:
    "Approve, flag, or reject product reviews and post official answers to customer questions.",
};

export default function AdminModerationPage() {
  return (
    <React.Suspense fallback={<ModerationSkeleton />}>
      <ModerationClient />
    </React.Suspense>
  );
}

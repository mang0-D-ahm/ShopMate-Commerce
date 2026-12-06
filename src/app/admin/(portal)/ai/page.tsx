import type { Metadata } from "next";
import * as React from "react";
import {
  AiAdminClient,
  AiAdminSkeleton,
} from "@/components/admin/ai-admin-client";

export const metadata: Metadata = {
  title: "AI Usage & Prompts | ShopMate Admin",
  description:
    "Monitor storefront AI telemetry, version system prompts, and manage safety guardrails.",
};

export default function AdminAiPage() {
  return (
    <React.Suspense fallback={<AiAdminSkeleton />}>
      <AiAdminClient />
    </React.Suspense>
  );
}

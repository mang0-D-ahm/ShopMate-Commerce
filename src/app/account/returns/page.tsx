import type { Metadata } from "next";
import * as React from "react";
import {
  ReturnsListClient,
  ReturnsSkeleton,
} from "@/components/account/returns-list-client";

export const metadata: Metadata = {
  title: "Returns & RMAs | ShopMate Commerce",
  description:
    "View return requests, track RMA progress, or start a new 30-day return.",
};

export default function AccountReturnsPage() {
  return (
    <React.Suspense fallback={<ReturnsSkeleton />}>
      <ReturnsListClient />
    </React.Suspense>
  );
}

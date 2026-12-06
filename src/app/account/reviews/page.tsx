import type { Metadata } from "next";
import * as React from "react";
import {
  ReviewsClient,
  ReviewsSkeleton,
} from "@/components/account/reviews-client";

export const metadata: Metadata = {
  title: "Reviews I Wrote | ShopMate Commerce",
  description:
    "View, write, edit, or delete your ShopMate product reviews and check moderation status.",
};

export default function AccountReviewsPage() {
  return (
    <React.Suspense fallback={<ReviewsSkeleton />}>
      <ReviewsClient />
    </React.Suspense>
  );
}

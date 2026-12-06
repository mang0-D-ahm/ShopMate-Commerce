import type { Metadata } from "next";
import * as React from "react";
import {
  WishlistClient,
  WishlistSkeleton,
} from "@/components/account/wishlist-client";

export const metadata: Metadata = {
  title: "Saved Wishlist | ShopMate Commerce",
  description:
    "View saved products, monitor stock availability, and move favorites to your cart.",
};

export default function AccountWishlistPage() {
  return (
    <React.Suspense fallback={<WishlistSkeleton />}>
      <WishlistClient />
    </React.Suspense>
  );
}

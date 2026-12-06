import type { Metadata } from "next";
import * as React from "react";
import {
  ProductsListClient,
  ProductsListSkeleton,
} from "@/components/admin/products-list-client";

export const metadata: Metadata = {
  title: "Products | ShopMate Admin",
  description:
    "Browse, filter, bulk import/export CSV, and manage catalog SKUs.",
};

export default function AdminProductsPage() {
  return (
    <React.Suspense fallback={<ProductsListSkeleton />}>
      <ProductsListClient />
    </React.Suspense>
  );
}

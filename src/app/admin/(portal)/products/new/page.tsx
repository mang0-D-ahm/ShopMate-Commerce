import type { Metadata } from "next";
import * as React from "react";
import {
  ProductEditorClient,
  ProductEditorSkeleton,
} from "@/components/admin/product-editor-client";

export const metadata: Metadata = {
  title: "New Product | ShopMate Admin",
  description:
    "Create a new catalog product with variants, pricing, specifications, and media.",
};

export default function AdminNewProductPage() {
  return (
    <React.Suspense fallback={<ProductEditorSkeleton />}>
      <ProductEditorClient mode="create" />
    </React.Suspense>
  );
}

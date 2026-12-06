import type { Metadata } from "next";
import * as React from "react";
import {
  ProductEditorClient,
  ProductEditorSkeleton,
} from "@/components/admin/product-editor-client";

export const metadata: Metadata = {
  title: "Edit Product | ShopMate Admin",
  description:
    "Edit product details, variant SKUs, pricing, specifications, and media.",
};

interface AdminEditProductPageProps {
  params: Promise<{ id: string }>;
}

async function EditProductContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <ProductEditorClient mode="edit" productId={decodeURIComponent(id)} />
  );
}

export default function AdminEditProductPage({
  params,
}: AdminEditProductPageProps) {
  return (
    <React.Suspense fallback={<ProductEditorSkeleton />}>
      <EditProductContent params={params} />
    </React.Suspense>
  );
}

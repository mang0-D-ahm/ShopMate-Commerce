import type { Metadata } from "next";
import * as React from "react";
import {
  CatalogTaxonomyClient,
  CatalogTaxonomySkeleton,
} from "@/components/admin/catalog-taxonomy-client";

export const metadata: Metadata = {
  title: "Categories, Brands & Tags | ShopMate Admin",
  description:
    "Manage ShopMate category trees, partner brands, and product tags.",
};

export default function AdminCatalogTaxonomyPage() {
  return (
    <React.Suspense fallback={<CatalogTaxonomySkeleton />}>
      <CatalogTaxonomyClient />
    </React.Suspense>
  );
}

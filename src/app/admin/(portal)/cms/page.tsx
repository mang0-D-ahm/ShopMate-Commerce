import type { Metadata } from "next";
import * as React from "react";
import {
  CmsManagerClient,
  CmsManagerSkeleton,
} from "@/components/admin/cms-client";

export const metadata: Metadata = {
  title: "CMS, Banners & FAQ | ShopMate Admin",
  description:
    "Create and publish storefront CMS pages, promotional banners, and customer FAQs.",
};

export default function AdminCmsPage() {
  return (
    <React.Suspense fallback={<CmsManagerSkeleton />}>
      <CmsManagerClient />
    </React.Suspense>
  );
}

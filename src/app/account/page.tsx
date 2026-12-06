import type { Metadata } from "next";
import { OverviewClient } from "@/components/account/overview-client";

export const metadata: Metadata = {
  title: "Account Overview | ShopMate Commerce",
  description:
    "View your recent orders, shipments, returns, and support updates.",
};

export default function AccountOverviewPage() {
  return <OverviewClient />;
}

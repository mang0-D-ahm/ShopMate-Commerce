import type { Metadata } from "next";
import { OverviewClient } from "@/components/account/overview-client";
import { mockApi } from "@/lib/api-mock";

export const metadata: Metadata = {
  title: "Account Overview | ShopMate Commerce",
  description:
    "View your recent orders, shipments, returns, and support updates.",
};

export default async function AccountOverviewPage() {
  const allTickets = await mockApi.admin.getTickets();

  return <OverviewClient allTickets={allTickets} />;
}

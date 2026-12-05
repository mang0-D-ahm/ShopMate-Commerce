import type { Metadata } from "next";
import { OrdersListClient } from "@/components/account/orders-list-client";

export const metadata: Metadata = {
  title: "Your Orders | ShopMate Commerce",
  description: "View and filter all orders placed on your ShopMate account.",
};

export default function AccountOrdersPage() {
  return <OrdersListClient />;
}

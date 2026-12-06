import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  Bot,
  Boxes,
  FileText,
  FolderTree,
  LayoutDashboard,
  LifeBuoy,
  MessageSquareWarning,
  Package,
  RotateCcw,
  ScrollText,
  Settings,
  ShoppingCart,
  Truck,
  UserCog,
  Users,
  Warehouse,
} from "lucide-react";
import type { AdminArea } from "@/lib/commerce-rules";

export interface AdminNavItem {
  label: string;
  href: string;
  area: AdminArea;
  icon: LucideIcon;
  exact?: boolean;
  keywords?: string[];
}

export interface AdminNavGroup {
  title: string;
  items: AdminNavItem[];
}

export const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  {
    title: "Overview",
    items: [
      {
        label: "Dashboard",
        href: "/admin",
        area: "dashboard",
        icon: LayoutDashboard,
        exact: true,
        keywords: ["kpi", "analytics", "overview", "home"],
      },
    ],
  },
  {
    title: "Catalog & Stock",
    items: [
      {
        label: "Products",
        href: "/admin/products",
        area: "catalog",
        icon: Package,
        keywords: ["sku", "variants", "catalog"],
      },
      {
        label: "Categories & Brands",
        href: "/admin/catalog",
        area: "catalog",
        icon: FolderTree,
        keywords: ["taxonomy", "brands"],
      },
      {
        label: "Inventory",
        href: "/admin/inventory",
        area: "inventory",
        icon: Boxes,
        keywords: ["stock", "on hand", "reorder", "movements"],
      },
      {
        label: "Warehouses",
        href: "/admin/warehouses",
        area: "inventory",
        icon: Warehouse,
        keywords: ["hubs", "ewr", "dfw", "rno"],
      },
    ],
  },
  {
    title: "Operations",
    items: [
      {
        label: "Orders",
        href: "/admin/orders",
        area: "orders",
        icon: ShoppingCart,
        keywords: ["fulfillment", "payments", "sm-"],
      },
      {
        label: "Shipments",
        href: "/admin/shipments",
        area: "fulfillment",
        icon: Truck,
        keywords: ["tracking", "carriers", "ups", "usps", "fedex"],
      },
      {
        label: "Returns / RMA",
        href: "/admin/returns",
        area: "returns",
        icon: RotateCcw,
        keywords: ["refunds", "inspection", "rma"],
      },
    ],
  },
  {
    title: "Customers & Content",
    items: [
      {
        label: "Customers",
        href: "/admin/customers",
        area: "customers",
        icon: Users,
        keywords: ["directory", "accounts"],
      },
      {
        label: "Reviews & Q&A",
        href: "/admin/moderation",
        area: "reviews",
        icon: MessageSquareWarning,
        keywords: ["moderation", "flagged", "ratings"],
      },
      {
        label: "Support Inbox",
        href: "/admin/tickets",
        area: "support",
        icon: LifeBuoy,
        keywords: ["tickets", "helpdesk", "handoff"],
      },
      {
        label: "CMS & Banners",
        href: "/admin/cms",
        area: "cms",
        icon: FileText,
        keywords: ["pages", "faq", "banners"],
      },
    ],
  },
  {
    title: "System",
    items: [
      {
        label: "Reports",
        href: "/admin/reports",
        area: "analytics",
        icon: BarChart3,
        keywords: ["revenue", "exports", "metrics"],
      },
      {
        label: "Staff & Roles",
        href: "/admin/staff",
        area: "staff",
        icon: UserCog,
        keywords: ["rbac", "permissions", "team"],
      },
      {
        label: "Audit Logs",
        href: "/admin/audit-logs",
        area: "audit_logs",
        icon: ScrollText,
        keywords: ["history", "security", "events"],
      },
      {
        label: "AI Usage & Prompts",
        href: "/admin/ai",
        area: "ai_usage",
        icon: Bot,
        keywords: ["tokens", "cost", "concierge", "prompts"],
      },
      {
        label: "Settings",
        href: "/admin/settings",
        area: "settings",
        icon: Settings,
        keywords: ["store", "policies", "tax", "shipping"],
      },
    ],
  },
];

export const ALL_ADMIN_NAV_ITEMS: AdminNavItem[] = ADMIN_NAV_GROUPS.flatMap(
  (group) => group.items
);

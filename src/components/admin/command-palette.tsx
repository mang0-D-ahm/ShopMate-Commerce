"use client";

import { cn } from "cn";
import {
  ArrowRight,
  CornerDownLeft,
  Package,
  Search,
  ShoppingCart,
  Users,
} from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { StatusBadge } from "@/components/shared/status-badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useCatalog } from "@/context/catalog-context";
import { useOrders } from "@/context/orders-context";
import { USERS } from "@/data/mock-db";
import { ALL_ADMIN_NAV_ITEMS } from "@/lib/admin-nav";
import {
  hasAdminAreaPermission,
  maskEmail,
  maskPhone,
  shouldMaskCustomerPii,
} from "@/lib/commerce-rules";
import { formatMoney } from "@/lib/format";
import type { StaffRole } from "@/types/commerce";

interface CommandResultItem {
  id: string;
  category: "pages" | "orders" | "products" | "customers";
  title: string;
  subtitle: string;
  monoBadge?: string;
  statusBadge?: string;
  href: string;
  icon: React.ReactNode;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeRole?: StaffRole;
}

const CATEGORY_LABELS: Record<CommandResultItem["category"], string> = {
  pages: "Admin Pages & Settings",
  orders: "Orders",
  products: "Products & SKUs",
  customers: "Customers",
};

export function CommandPalette({
  open,
  onOpenChange,
  activeRole,
}: CommandPaletteProps) {
  const router = useRouter();
  const { products } = useCatalog();
  const { orders } = useOrders();
  const [query, setQuery] = React.useState("");
  const [selectedIndex, setSelectedIndex] = React.useState(0);

  const maskPii = shouldMaskCustomerPii(activeRole);
  const canOrders = hasAdminAreaPermission(activeRole, "orders");
  const canProducts =
    hasAdminAreaPermission(activeRole, "catalog") ||
    hasAdminAreaPermission(activeRole, "inventory");
  const canCustomers = hasAdminAreaPermission(activeRole, "customers");

  const results = React.useMemo<CommandResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const items: CommandResultItem[] = [];

    // 1. Admin Pages & Settings
    const permittedPages = ALL_ADMIN_NAV_ITEMS.filter((item) =>
      hasAdminAreaPermission(activeRole, item.area)
    );
    const matchingPages = permittedPages
      .filter((item) => {
        if (!q) return true;
        const haystack = [
          item.label,
          item.href,
          ...(item.keywords ?? []),
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      })
      .slice(0, q ? 6 : 6);

    for (const page of matchingPages) {
      const Icon = page.icon;
      items.push({
        id: `page:${page.href}`,
        category: "pages",
        title: page.label,
        subtitle: page.href,
        href: page.href,
        icon: <Icon className="size-4 text-zinc-500" />,
      });
    }

    // 2. Orders
    if (canOrders) {
      const matchingOrders = orders
        .filter((o) => {
          if (!q) return false;
          const haystack = `${o.orderNumber} ${o.customerName} ${maskPii ? "" : o.customerEmail}`.toLowerCase();
          return haystack.includes(q);
        })
        .slice(0, 5);

      for (const order of matchingOrders) {
        items.push({
          id: `order:${order.id}`,
          category: "orders",
          title: `${order.orderNumber} — ${order.customerName}`,
          subtitle: `${maskPii ? maskEmail(order.customerEmail) : order.customerEmail} · ${formatMoney(order.totalCents)}`,
          statusBadge: order.status,
          href: `/admin/orders?q=${encodeURIComponent(order.orderNumber)}`,
          icon: <ShoppingCart className="size-4 text-indigo-600" />,
        });
      }
    }

    // 3. Products & SKUs
    if (canProducts) {
      const matchedSkus: CommandResultItem[] = [];
      for (const product of products) {
        if (!q) break;
        for (const variant of product.variants) {
          const haystack =
            `${product.name} ${variant.sku} ${variant.title}`.toLowerCase();
          if (haystack.includes(q)) {
            matchedSkus.push({
              id: `sku:${variant.id}`,
              category: "products",
              title: product.name,
              subtitle: `${variant.title} · ${formatMoney(variant.priceCents)}`,
              monoBadge: variant.sku,
              href: `/admin/products?q=${encodeURIComponent(variant.sku)}`,
              icon: <Package className="size-4 text-emerald-600" />,
            });
          }
          if (matchedSkus.length >= 6) break;
        }
        if (matchedSkus.length >= 6) break;
      }
      items.push(...matchedSkus);
    }

    // 4. Customers
    if (canCustomers) {
      const customerUsers = USERS.filter((u) => u.userType === "customer");
      const matchingCustomers = customerUsers
        .filter((cust) => {
          if (!q) return false;
          const haystack = `${cust.fullName} ${maskPii ? maskEmail(cust.email) : cust.email} ${cust.id}`.toLowerCase();
          return haystack.includes(q);
        })
        .slice(0, 4);

      for (const cust of matchingCustomers) {
        const displayEmail = maskPii ? maskEmail(cust.email) : cust.email;
        const displayPhone = maskPii ? maskPhone(cust.phone) : cust.phone;
        items.push({
          id: `cust:${cust.id}`,
          category: "customers",
          title: cust.fullName,
          subtitle: displayPhone
            ? `${displayEmail} · ${displayPhone}`
            : displayEmail,
          statusBadge: cust.status,
          href: `/admin/customers?q=${encodeURIComponent(maskPii ? cust.fullName : cust.email)}`,
          icon: <Users className="size-4 text-sky-600" />,
        });
      }
    }

    return items;
  }, [query, activeRole, canOrders, canProducts, canCustomers, orders, products, maskPii]);

  const grouped = React.useMemo(() => {
    const order: CommandResultItem["category"][] = [
      "pages",
      "orders",
      "products",
      "customers",
    ];
    return order
      .map((category) => ({
        category,
        label: CATEGORY_LABELS[category],
        items: results.filter((r) => r.category === category),
      }))
      .filter((g) => g.items.length > 0);
  }, [results]);

  const navigateToItem = React.useCallback(
    (item: CommandResultItem) => {
      onOpenChange(false);
      setQuery("");
      router.push(item.href);
    },
    [onOpenChange, router]
  );

  const handleOpenChange = (nextOpen: boolean) => {
    onOpenChange(nextOpen);
    if (!nextOpen) {
      setQuery("");
      setSelectedIndex(0);
    }
  };

  const activeSelection = Math.min(
    selectedIndex,
    Math.max(0, results.length - 1)
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (results.length > 0) {
        setSelectedIndex((prev) => (prev + 1) % results.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (results.length > 0) {
        setSelectedIndex((prev) =>
          (prev - 1 + results.length) % results.length
        );
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = results[activeSelection];
      if (chosen) {
        navigateToItem(chosen);
      }
    }
  };

  // Precompute flat indices cleanly
  const flatIndexById = new Map<string, number>();
  results.forEach((item, index) => {
    flatIndexById.set(item.id, index);
  });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="overflow-hidden p-0 sm:max-w-xl"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Admin Command Palette</DialogTitle>
          <DialogDescription>
            Quickly search admin routes, orders, SKUs, and customers.
          </DialogDescription>
        </DialogHeader>

        {/* Search Input Row */}
        <div className="flex items-center gap-2.5 border-b border-zinc-200 px-4 py-3">
          <Search className="size-4 shrink-0 text-zinc-400" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Jump to admin pages, SM-100245, SKUs, or customers..."
            className="h-8 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
          />
          <kbd className="hidden rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-500 sm:inline-block">
            ESC
          </kbd>
        </div>

        {/* Grouped Results */}
        <div className="max-h-96 overflow-y-auto p-2">
          {grouped.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-zinc-500">
              No matching pages, orders, SKUs, or customers for &ldquo;{query}
              &rdquo;.
            </div>
          ) : (
            <div className="space-y-3">
              {grouped.map((group) => (
                <div key={group.category} className="space-y-1">
                  <p className="px-2.5 pt-1 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                    {group.label}
                  </p>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const idx = flatIndexById.get(item.id) ?? -1;
                      const isSelected = idx === activeSelection;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setSelectedIndex(idx)}
                          onClick={() => navigateToItem(item)}
                          className={cn(
                            "flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors",
                            isSelected
                              ? "bg-indigo-50 text-indigo-950"
                              : "text-zinc-800 hover:bg-zinc-50"
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-zinc-200 bg-white">
                              {item.icon}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-zinc-900">
                                {item.title}
                              </p>
                              <p className="truncate text-xs text-zinc-500">
                                {item.subtitle}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            {item.monoBadge ? (
                              <span className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-700">
                                {item.monoBadge}
                              </span>
                            ) : null}
                            {item.statusBadge ? (
                              <StatusBadge status={item.statusBadge} />
                            ) : null}
                            <ArrowRight
                              className={cn(
                                "size-3.5 transition-opacity",
                                isSelected
                                  ? "text-indigo-600 opacity-100"
                                  : "opacity-0"
                              )}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Hint */}
        <div className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50 px-4 py-2 text-[11px] text-zinc-500">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-zinc-200 bg-white px-1 py-0.5 font-mono text-[10px]">
                ↑↓
              </kbd>
              Navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="inline-flex items-center rounded border border-zinc-200 bg-white px-1 py-0.5 font-mono text-[10px]">
                <CornerDownLeft className="size-2.5" />
              </kbd>
              Open
            </span>
          </div>
          {!query ? (
            <span>Type an order number, SKU, or customer name to search</span>
          ) : (
            <span>{results.length} results</span>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

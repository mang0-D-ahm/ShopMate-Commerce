import { Database, Package } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { mockApi } from "@/lib/api-mock";
import {
  formatDate,
  formatMoney,
  formatStatusLabel,
  getStatusBadgeClass,
} from "@/lib/format";

export default async function Home() {
  const [
    categories,
    brands,
    products,
    warehouses,
    orders,
    returns,
    tickets,
    kpis,
  ] = await Promise.all([
    mockApi.store.getCategories(),
    mockApi.store.getBrands(),
    mockApi.store.getProducts(),
    mockApi.admin.getWarehouses(),
    mockApi.admin.getOrders(),
    mockApi.admin.getReturns(),
    mockApi.admin.getTickets(),
    mockApi.admin.getDashboardKpis(),
  ]);

  const variantCount = products.reduce(
    (sum, product) => sum + product.variants.length,
    0
  );

  const sampleOrder =
    orders.find((order) => order.orderNumber === "SM-100245") ?? orders[0];
  const sampleProduct = products[0];
  const sampleVariant =
    sampleProduct?.variants.find((variant) => variant.isDefault) ??
    sampleProduct?.variants[0];

  const metrics = [
    { label: "Categories", value: categories.length },
    { label: "Brands", value: brands.length },
    { label: "Products", value: products.length },
    { label: "Variants", value: variantCount },
    { label: "Warehouses", value: warehouses.length },
    { label: "Orders", value: orders.length },
    { label: "Returns", value: returns.length },
    { label: "Tickets", value: tickets.length },
  ];

  return (
    <main className="flex min-h-screen flex-1 items-center justify-center bg-zinc-50 px-4 py-12">
      <Card className="w-full max-w-2xl bg-white shadow-sm">
        <CardHeader className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-medium tracking-wide text-indigo-600 uppercase">
            <Database className="size-4" />
            <span>Step 2 · Domain &amp; Mock API Verification</span>
          </div>
          <CardTitle className="text-xl font-semibold tracking-tight text-zinc-900">
            ShopMate Commerce — Data Layer Ready
          </CardTitle>
          <CardDescription className="text-sm text-zinc-600">
            Deterministic domain dataset, business rules, formatting helpers,
            and async <span className="font-mono text-xs">mockApi</span>{" "}
            service layer loaded cleanly.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {metrics.map((metric) => (
              <div
                key={metric.label}
                className="rounded-lg border border-zinc-200 bg-zinc-50/70 px-3.5 py-3"
              >
                <p className="text-xs font-medium text-zinc-600">
                  {metric.label}
                </p>
                <p className="mt-1 font-mono text-lg font-semibold tracking-tight text-zinc-900">
                  {metric.value}
                </p>
              </div>
            ))}
          </div>

          <Separator />

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-600">
                  Sample Catalog Price
                </span>
                <span className="font-mono text-xs text-zinc-600">
                  {sampleVariant?.sku}
                </span>
              </div>
              <p className="mt-1.5 truncate text-sm font-medium text-zinc-900">
                {sampleProduct?.name}
              </p>
              <p className="mt-1 font-mono text-base font-semibold text-indigo-600">
                {formatMoney(sampleVariant?.priceCents ?? 0)}
              </p>
            </div>

            {sampleOrder ? (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-zinc-900">
                    {sampleOrder.orderNumber}
                  </span>
                  <Badge className={getStatusBadgeClass(sampleOrder.status)}>
                    <Package className="size-3" />
                    {formatStatusLabel(sampleOrder.status)}
                  </Badge>
                </div>
                <p className="mt-1.5 text-sm font-medium text-zinc-900">
                  {sampleOrder.customerName} ·{" "}
                  <span className="font-mono">
                    {formatMoney(sampleOrder.totalCents)}
                  </span>
                </p>
                <p className="mt-1 text-xs text-zinc-600">
                  Placed {formatDate(sampleOrder.createdAt)} ·{" "}
                  {sampleOrder.items.length} items
                </p>
              </div>
            ) : null}
          </div>
        </CardContent>

        <CardFooter className="flex-wrap justify-between gap-2 bg-zinc-50/60">
          <span className="font-mono text-xs text-zinc-600">
            Low-stock SKUs: {kpis.lowStockSkuCount} · Open tickets:{" "}
            {kpis.openTicketsCount}
          </span>
          <span className="font-mono text-xs font-medium text-zinc-900">
            Gross revenue: {formatMoney(kpis.grossRevenueCents)}
          </span>
        </CardFooter>
      </Card>
    </main>
  );
}

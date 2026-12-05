import { Database, Package } from "lucide-react";
import { StatusBadge } from "@/components/shared/status-badge";
import { SampleCartButton } from "@/components/storefront/sample-cart-button";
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
import { formatDate, formatMoney } from "@/lib/format";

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
  const sampleImage =
    sampleProduct?.images.find((image) => image.isPrimary)?.url ??
    sampleProduct?.images[0]?.url ??
    "";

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
    <section className="flex min-h-[calc(100vh-4rem)] items-center justify-center bg-zinc-50 px-4 py-12">
      <Card className="w-full max-w-2xl bg-white shadow-sm">
        <CardHeader className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-medium tracking-wide text-indigo-600 uppercase">
            <Database className="size-4" />
            <span>Step 3 · Storefront Shell &amp; Cart Ready</span>
          </div>
          <CardTitle className="text-xl font-semibold tracking-tight text-zinc-900">
            ShopMate Commerce — Storefront Shell Ready
          </CardTitle>
          <CardDescription className="text-sm text-zinc-600">
            Navbar, responsive drawer, footer, floating quick-cart trigger, and{" "}
            <span className="font-mono text-xs">CartProvider</span> are mounted
            over the <span className="font-mono text-xs">mockApi</span> data
            layer.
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
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="font-mono text-base font-semibold text-indigo-600">
                  {formatMoney(sampleVariant?.priceCents ?? 0)}
                </p>
                {sampleProduct && sampleVariant ? (
                  <SampleCartButton
                    item={{
                      productId: sampleProduct.id,
                      variantId: sampleVariant.id,
                      sku: sampleVariant.sku,
                      productName: sampleProduct.name,
                      variantTitle: sampleVariant.title,
                      imageUrl: sampleImage,
                      unitPriceCents: sampleVariant.priceCents,
                    }}
                  />
                ) : null}
              </div>
            </div>

            {sampleOrder ? (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-zinc-900">
                    {sampleOrder.orderNumber}
                  </span>
                  <StatusBadge
                    status={sampleOrder.status}
                    icon={<Package className="size-3" />}
                  />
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
    </section>
  );
}

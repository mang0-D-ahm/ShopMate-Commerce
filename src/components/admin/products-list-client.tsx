"use client";

import {
  Archive,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Star,
  Upload,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { CsvImportDialog } from "@/components/admin/csv-import-dialog";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/context/auth-context";
import { useCatalog } from "@/context/catalog-context";
import { canWriteCatalog } from "@/lib/commerce-rules";
import { formatMoney } from "@/lib/format";
import type { ProductStatus } from "@/types/commerce";

export function ProductsListSkeleton() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-14 w-full rounded-xl" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

function escapeCsvField(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function ProductsListClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") ?? "";

  const { currentUser } = useAuth();
  const {
    products,
    categories,
    brands,
    duplicateProduct,
    setProductStatus,
  } = useCatalog();

  const [searchQuery, setSearchQuery] = React.useState(initialQuery);
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [categoryFilter, setCategoryFilter] = React.useState<string>("all");
  const [brandFilter, setBrandFilter] = React.useState<string>("all");
  const [importOpen, setImportOpen] = React.useState(false);

  const canWrite = canWriteCatalog(currentUser?.staffRole);

  const categoriesById = React.useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );
  const brandsById = React.useMemo(
    () => new Map(brands.map((b) => [b.id, b])),
    [brands]
  );

  const statusCounts = React.useMemo(() => {
    let active = 0;
    let draft = 0;
    let archived = 0;
    for (const p of products) {
      if (p.status === "active") active += 1;
      else if (p.status === "draft") draft += 1;
      else archived += 1;
    }
    return { total: products.length, active, draft, archived };
  }, [products]);

  const filteredProducts = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((product) => {
      if (statusFilter !== "all" && product.status !== statusFilter) {
        return false;
      }
      if (categoryFilter !== "all" && product.categoryId !== categoryFilter) {
        return false;
      }
      if (brandFilter !== "all" && product.brandId !== brandFilter) {
        return false;
      }
      if (q) {
        const skuMatch = product.variants.some((v) =>
          v.sku.toLowerCase().includes(q)
        );
        const nameMatch =
          product.name.toLowerCase().includes(q) ||
          product.slug.toLowerCase().includes(q);
        if (!nameMatch && !skuMatch) return false;
      }
      return true;
    });
  }, [products, statusFilter, categoryFilter, brandFilter, searchQuery]);

  const handleExportCsv = () => {
    const headers = [
      "id",
      "name",
      "slug",
      "category",
      "brand",
      "defaultSku",
      "variantCount",
      "minPriceUsd",
      "maxPriceUsd",
      "status",
      "ratingAvg",
    ];

    const lines = [headers.join(",")];
    for (const product of filteredProducts) {
      const catName = categoriesById.get(product.categoryId)?.name ?? "";
      const brandName = brandsById.get(product.brandId)?.name ?? "";
      const defaultVar =
        product.variants.find((v) => v.isDefault) ?? product.variants[0];
      const prices = product.variants.map((v) => v.priceCents);
      const minCents = prices.length ? Math.min(...prices) : 0;
      const maxCents = prices.length ? Math.max(...prices) : 0;

      lines.push(
        [
          product.id,
          product.name,
          product.slug,
          catName,
          brandName,
          defaultVar?.sku ?? "",
          String(product.variants.length),
          (minCents / 100).toFixed(2),
          (maxCents / 100).toFixed(2),
          product.status,
          product.ratingAvg.toFixed(1),
        ]
          .map(escapeCsvField)
          .join(",")
      );
    }

    const csvBlob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(csvBlob);
    const link = document.createElement("a");
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `shopmate-products-${dateStamp}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredProducts.length} products to CSV`);
  };

  const handleDuplicate = async (productId: string) => {
    const res = await duplicateProduct(productId);
    if (res.ok) {
      toast.success(`Duplicated as "${res.data.name}" (Draft)`, {
        action: {
          label: "Edit Copy",
          onClick: () => router.push(`/admin/products/${res.data.id}`),
        },
      });
    } else {
      toast.error(res.error);
    }
  };

  const handleToggleArchive = async (id: string, currentStatus: ProductStatus) => {
    const nextStatus: ProductStatus =
      currentStatus === "archived" ? "active" : "archived";
    const res = await setProductStatus(id, nextStatus);
    if (res.ok) {
      toast.success(
        `${res.data.name} ${nextStatus === "archived" ? "archived" : "activated"}`
      );
    }
  };

  const handleResetFilters = () => {
    setSearchQuery("");
    setStatusFilter("all");
    setCategoryFilter("all");
    setBrandFilter("all");
  };

  return (
    <div className="space-y-5">
      {/* Read-only RBAC Banner */}
      {!canWrite ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>Read-Only Catalog View:</strong> Your current staff role can
            inspect products, filter SKUs, and export CSVs. Creating, editing,
            importing, or archiving products requires Catalog, Store Manager, or
            Super Admin access.
          </span>
        </div>
      ) : null}

      {/* Header & Top Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Products
          </h1>
          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-600">
            <span>
              <strong className="font-mono text-zinc-900">
                {statusCounts.total}
              </strong>{" "}
              total
            </span>
            <span>·</span>
            <span className="text-emerald-700">
              <strong className="font-mono">{statusCounts.active}</strong>{" "}
              active
            </span>
            <span>·</span>
            <span className="text-amber-700">
              <strong className="font-mono">{statusCounts.draft}</strong> draft
            </span>
            <span>·</span>
            <span className="text-zinc-500">
              <strong className="font-mono">{statusCounts.archived}</strong>{" "}
              archived
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            className="h-9 border-zinc-200 text-xs text-zinc-700"
          >
            <Download className="size-3.5" />
            <span>Export CSV</span>
          </Button>

          {canWrite ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setImportOpen(true)}
                className="h-9 border-zinc-200 text-xs text-zinc-700"
              >
                <Upload className="size-3.5" />
                <span>Import CSV</span>
              </Button>

              <Button
                asChild
                size="sm"
                className="h-9 bg-indigo-600 text-xs text-white hover:bg-indigo-700"
              >
                <Link href="/admin/products/new">
                  <Plus className="size-3.5" />
                  <span>Add Product</span>
                </Link>
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {/* Compact Filter Toolbar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm md:grid-cols-12">
        <div className="relative md:col-span-5">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by product name, slug, or SKU..."
            className="h-9 pl-9 pr-8 text-sm"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        <div className="md:col-span-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-full bg-white text-xs">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="draft">Draft</SelectItem>
              <SelectItem value="archived">Archived</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="md:col-span-3">
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="h-9 w-full bg-white text-xs">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {categories.map((cat) => (
                <SelectItem key={cat.id} value={cat.id}>
                  {cat.parentId ? `↳ ${cat.name}` : cat.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="md:col-span-2">
          <Select value={brandFilter} onValueChange={setBrandFilter}>
            <SelectTrigger className="h-9 w-full bg-white text-xs">
              <SelectValue placeholder="Brand" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Brands</SelectItem>
              {brands.map((brand) => (
                <SelectItem key={brand.id} value={brand.id}>
                  {brand.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Products Table or Empty State */}
      {filteredProducts.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
            <Package className="size-5" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-zinc-900">
            No products match your filters
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            Adjust your search query, status, category, or brand filters.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={handleResetFilters}
            className="mt-5 border-zinc-200"
          >
            <RotateCcw className="size-4" />
            <span>Reset Filters</span>
          </Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-zinc-200 bg-zinc-50/70 hover:bg-zinc-50/70">
                  <TableHead className="px-5 text-xs font-semibold text-zinc-600">
                    Product
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Category &amp; Brand
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Variants
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Price Range
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Status
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-zinc-600">
                    Rating
                  </TableHead>
                  <TableHead className="px-5 text-right text-xs font-semibold text-zinc-600">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {filteredProducts.map((product) => {
                  const primaryImage =
                    product.images.find((i) => i.isPrimary) ??
                    product.images[0];
                  const categoryName =
                    categoriesById.get(product.categoryId)?.name ?? "—";
                  const brandName =
                    brandsById.get(product.brandId)?.name ?? "—";
                  const defaultVariant =
                    product.variants.find((v) => v.isDefault) ??
                    product.variants[0];
                  const prices = product.variants.map((v) => v.priceCents);
                  const minPrice = prices.length ? Math.min(...prices) : 0;
                  const maxPrice = prices.length ? Math.max(...prices) : 0;

                  return (
                    <TableRow
                      key={product.id}
                      className="border-zinc-200 text-[13px]"
                    >
                      <TableCell className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <div className="size-10 shrink-0 overflow-hidden rounded-md border border-zinc-200 bg-zinc-100">
                            {primaryImage?.url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={primaryImage.url}
                                alt={primaryImage.alt || product.name}
                                className="size-full object-cover"
                              />
                            ) : null}
                          </div>
                          <div className="min-w-0">
                            <Link
                              href={`/admin/products/${product.id}`}
                              className="block max-w-xs truncate font-medium text-zinc-900 hover:text-indigo-600"
                            >
                              {product.name}
                            </Link>
                            <p className="truncate font-mono text-[11px] text-zinc-500">
                              {product.slug}
                            </p>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell>
                        <p className="font-medium text-zinc-800">
                          {categoryName}
                        </p>
                        <p className="text-xs text-zinc-500">{brandName}</p>
                      </TableCell>

                      <TableCell>
                        <p className="text-xs font-medium text-zinc-800">
                          {product.variants.length}{" "}
                          {product.variants.length === 1
                            ? "variant"
                            : "variants"}
                        </p>
                        {defaultVariant ? (
                          <p className="font-mono text-[11px] text-zinc-500">
                            {defaultVariant.sku}
                          </p>
                        ) : null}
                      </TableCell>

                      <TableCell className="font-mono text-xs font-semibold text-zinc-900">
                        {minPrice === maxPrice
                          ? formatMoney(minPrice)
                          : `${formatMoney(minPrice)} – ${formatMoney(maxPrice)}`}
                      </TableCell>

                      <TableCell>
                        <StatusBadge status={product.status} />
                      </TableCell>

                      <TableCell>
                        <span className="inline-flex items-center gap-1 text-xs text-zinc-700">
                          <Star className="size-3.5 fill-amber-400 text-amber-400" />
                          <span className="font-mono font-medium">
                            {product.ratingAvg.toFixed(1)}
                          </span>
                          <span className="text-zinc-400">
                            ({product.ratingCount})
                          </span>
                        </span>
                      </TableCell>

                      <TableCell className="px-5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            asChild
                            variant="ghost"
                            size="icon-xs"
                            title={canWrite ? "Edit product" : "View product"}
                            className="text-zinc-600 hover:text-indigo-600"
                          >
                            <Link
                              href={`/admin/products/${product.id}`}
                              aria-label={`${canWrite ? "Edit" : "View"} ${product.name}`}
                            >
                              {canWrite ? (
                                <Pencil className="size-3.5" />
                              ) : (
                                <Eye className="size-3.5" />
                              )}
                            </Link>
                          </Button>

                          {canWrite ? (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={`Duplicate ${product.name}`}
                                title="Duplicate product"
                                onClick={() => handleDuplicate(product.id)}
                                className="text-zinc-600 hover:text-indigo-600"
                              >
                                <Copy className="size-3.5" />
                              </Button>

                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={`${
                                  product.status === "archived"
                                    ? "Activate"
                                    : "Archive"
                                } ${product.name}`}
                                title={
                                  product.status === "archived"
                                    ? "Activate product"
                                    : "Archive product"
                                }
                                onClick={() =>
                                  handleToggleArchive(
                                    product.id,
                                    product.status
                                  )
                                }
                                className={
                                  product.status === "archived"
                                    ? "text-emerald-600 hover:text-emerald-700"
                                    : "text-zinc-500 hover:text-rose-600"
                                }
                              >
                                {product.status === "archived" ? (
                                  <CheckCircle2 className="size-3.5" />
                                ) : (
                                  <Archive className="size-3.5" />
                                )}
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {canWrite ? (
        <CsvImportDialog open={importOpen} onOpenChange={setImportOpen} />
      ) : null}
    </div>
  );
}

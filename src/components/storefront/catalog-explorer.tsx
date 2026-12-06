"use client";

import { cn } from "cn";
import {
  Check,
  SearchX,
  SlidersHorizontal,
  Star,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { setLiveVariantStock } from "@/context/cart-context";
import { apiGet, IS_API_MODE } from "@/lib/api-client";
import { mockApi } from "@/lib/api-mock";
import type {
  Brand,
  Category,
  Product,
  ProductQueryFilters,
} from "@/types/commerce";
import { ProductCard } from "./product-card";

type SortOption = NonNullable<ProductQueryFilters["sort"]>;

const SORT_OPTIONS: { value: SortOption; label: string }[] = [
  { value: "featured", label: "Featured" },
  { value: "best_selling", label: "Best Selling" },
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price: Low to High" },
  { value: "price_desc", label: "Price: High to Low" },
  { value: "rating", label: "Top Rated" },
];

const PRICE_PRESETS = [
  { label: "Under $50", min: "", max: "50" },
  { label: "$50 – $150", min: "50", max: "150" },
  { label: "$150 – $500", min: "150", max: "500" },
  { label: "$500+", min: "500", max: "" },
] as const;

const RATING_OPTIONS = [
  { value: "4", label: "4★ & up" },
  { value: "3", label: "3★ & up" },
  { value: "", label: "Any" },
] as const;

export interface CatalogExplorerProps {
  mode: "category" | "search";
  lockedCategorySlug?: string;
  categories: Category[];
  subcategories?: Category[];
  brands: Brand[];
  brandProductCounts: Record<string, number>;
  initialProducts: Product[];
}

export function CatalogExplorerSkeleton() {
  return (
    <div className="flex flex-col gap-8 lg:flex-row">
      <aside className="hidden w-64 shrink-0 space-y-6 lg:block">
        <Skeleton className="h-44 w-full rounded-lg" />
        <Skeleton className="h-40 w-full rounded-lg" />
        <Skeleton className="h-32 w-full rounded-lg" />
      </aside>
      <div className="flex-1 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-9 w-44" />
        </div>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="overflow-hidden rounded-lg border border-zinc-200 bg-white p-4"
            >
              <Skeleton className="aspect-[4/3] w-full rounded-md" />
              <Skeleton className="mt-4 h-3 w-24" />
              <Skeleton className="mt-2 h-4 w-full" />
              <Skeleton className="mt-2 h-4 w-2/3" />
              <Skeleton className="mt-4 h-9 w-full rounded-lg" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CatalogExplorer({
  mode,
  lockedCategorySlug,
  categories,
  subcategories = [],
  brands,
  brandProductCounts,
  initialProducts,
}: CatalogExplorerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [mobileFiltersOpen, setMobileFiltersOpen] = React.useState(false);

  const qParam = searchParams.get("q") ?? "";
  const categoryParam = searchParams.get("category") ?? "";
  const brandParam = searchParams.get("brand") ?? "";
  const minPriceParam = searchParams.get("minPrice") ?? "";
  const maxPriceParam = searchParams.get("maxPrice") ?? "";
  const ratingParam = searchParams.get("rating") ?? "";
  const inStockParam = searchParams.get("inStock") === "true";
  const sortParam = (searchParams.get("sort") as SortOption | null) ?? "featured";

  const selectedBrandTokens = React.useMemo(
    () =>
      brandParam
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    [brandParam]
  );

  const selectedBrandIds = React.useMemo(() => {
    const ids: string[] = [];
    for (const token of selectedBrandTokens) {
      const matched = brands.find(
        (b) => b.id === token || b.slug.toLowerCase() === token.toLowerCase()
      );
      if (matched) ids.push(matched.id);
    }
    return ids;
  }, [selectedBrandTokens, brands]);

  const priceKey = `${minPriceParam}|${maxPriceParam}`;
  const [priceDraft, setPriceDraft] = React.useState<{
    key: string;
    min: string;
    max: string;
  }>({ key: priceKey, min: minPriceParam, max: maxPriceParam });
  const minPriceDraft = priceDraft.key === priceKey ? priceDraft.min : minPriceParam;
  const maxPriceDraft = priceDraft.key === priceKey ? priceDraft.max : maxPriceParam;

  const [products, setProducts] = React.useState<Product[]>(initialProducts);
  const [isUpdating, setIsUpdating] = React.useState(false);

  const activeCategorySlug =
    mode === "category"
      ? categoryParam || lockedCategorySlug
      : categoryParam || undefined;

  const validSort: SortOption = SORT_OPTIONS.some(
    (opt) => opt.value === sortParam
  )
    ? sortParam
    : "featured";

  React.useEffect(() => {
    let cancelled = false;
    const minDollars = minPriceParam ? Number(minPriceParam) : undefined;
    const maxDollars = maxPriceParam ? Number(maxPriceParam) : undefined;
    const minRating = ratingParam ? Number(ratingParam) : undefined;

    const timer = window.setTimeout(async () => {
      setIsUpdating(true);
      let nextProducts: Product[] = [];
      if (IS_API_MODE) {
        try {
          const qs = new URLSearchParams();
          if (qParam) qs.set("q", qParam);
          if (activeCategorySlug) qs.set("category", activeCategorySlug);
          if (selectedBrandIds.length > 0) {
            const firstSlug = brands.find((b) => b.id === selectedBrandIds[0])?.slug;
            if (firstSlug) qs.set("brand", firstSlug);
          }
          if (minDollars !== undefined && !Number.isNaN(minDollars)) {
            qs.set("min_price_cents", String(Math.round(minDollars * 100)));
          }
          if (maxDollars !== undefined && !Number.isNaN(maxDollars)) {
            qs.set("max_price_cents", String(Math.round(maxDollars * 100)));
          }
          if (inStockParam) qs.set("in_stock", "true");
          qs.set("sort", validSort);
          qs.set("page_size", "50");

          const payload = await apiGet<{
            items: Array<
              Omit<Product, "variants" | "description" | "specs"> & {
                defaultVariant?: (Product["variants"][number] & {
                  availableStock?: number;
                }) | null;
              }
            >;
          }>(`/v1/store/products?${qs.toString()}`, { realm: "customer" });

          nextProducts = (payload.items ?? []).map((item) => {
            const dv = item.defaultVariant;
            if (dv && typeof dv.availableStock === "number") {
              setLiveVariantStock(dv.id, dv.availableStock);
            }
            return {
              ...item,
              description: item.shortDesc,
              specs: {},
              variants: dv
                ? [
                    {
                      id: dv.id,
                      productId: item.id,
                      sku: dv.sku,
                      title: dv.title,
                      priceCents: dv.priceCents,
                      compareAtCents: dv.compareAtCents ?? undefined,
                      weightGrams: dv.weightGrams ?? 0,
                      options: dv.options ?? {},
                      isDefault: Boolean(dv.isDefault),
                    },
                  ]
                : [],
            };
          });
          if (selectedBrandIds.length > 1) {
            const brandSet = new Set(selectedBrandIds);
            nextProducts = nextProducts.filter((p) => brandSet.has(p.brandId));
          }
          if (minRating !== undefined && !Number.isNaN(minRating)) {
            nextProducts = nextProducts.filter((p) => p.ratingAvg >= minRating);
          }
        } catch {
          nextProducts = await mockApi.store.getProducts({
            q: qParam || undefined,
            categorySlug: activeCategorySlug,
            brandIds: selectedBrandIds.length > 0 ? selectedBrandIds : undefined,
            minPriceCents:
              minDollars !== undefined && !Number.isNaN(minDollars)
                ? Math.round(minDollars * 100)
                : undefined,
            maxPriceCents:
              maxDollars !== undefined && !Number.isNaN(maxDollars)
                ? Math.round(maxDollars * 100)
                : undefined,
            minRating:
              minRating !== undefined && !Number.isNaN(minRating)
                ? minRating
                : undefined,
            inStockOnly: inStockParam || undefined,
            sort: validSort,
          });
        }
      } else {
        nextProducts = await mockApi.store.getProducts({
          q: qParam || undefined,
          categorySlug: activeCategorySlug,
          brandIds: selectedBrandIds.length > 0 ? selectedBrandIds : undefined,
          minPriceCents:
            minDollars !== undefined && !Number.isNaN(minDollars)
              ? Math.round(minDollars * 100)
              : undefined,
          maxPriceCents:
            maxDollars !== undefined && !Number.isNaN(maxDollars)
              ? Math.round(maxDollars * 100)
              : undefined,
          minRating:
            minRating !== undefined && !Number.isNaN(minRating)
              ? minRating
              : undefined,
          inStockOnly: inStockParam || undefined,
          sort: validSort,
        });
      }
      if (!cancelled) {
        setProducts(nextProducts);
        setIsUpdating(false);
      }
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    qParam,
    activeCategorySlug,
    selectedBrandIds,
    minPriceParam,
    maxPriceParam,
    ratingParam,
    inStockParam,
    validSort,
    brands,
  ]);

  const updateUrlParams = React.useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === "") {
          next.delete(key);
        } else {
          next.set(key, value);
        }
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const toggleBrand = (brand: Brand) => {
    const isSelected = selectedBrandIds.includes(brand.id);
    const nextSlugs = isSelected
      ? brands
          .filter(
            (b) => selectedBrandIds.includes(b.id) && b.id !== brand.id
          )
          .map((b) => b.slug)
      : [
          ...brands
            .filter((b) => selectedBrandIds.includes(b.id))
            .map((b) => b.slug),
          brand.slug,
        ];
    updateUrlParams({
      brand: nextSlugs.length > 0 ? nextSlugs.join(",") : null,
    });
  };

  const applyPriceRange = (minVal: string, maxVal: string) => {
    const cleanMin = minVal.trim();
    const cleanMax = maxVal.trim();
    updateUrlParams({
      minPrice:
        cleanMin && !Number.isNaN(Number(cleanMin)) && Number(cleanMin) >= 0
          ? cleanMin
          : null,
      maxPrice:
        cleanMax && !Number.isNaN(Number(cleanMax)) && Number(cleanMax) >= 0
          ? cleanMax
          : null,
    });
  };

  const resetAllFilters = () => {
    const next = new URLSearchParams();
    if (mode === "search" && qParam) {
      next.set("q", qParam);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const resetIncludingQuery = () => {
    router.replace(pathname, { scroll: false });
  };

  const relevantBrands = React.useMemo(
    () => brands.filter((b) => (brandProductCounts[b.id] ?? 0) > 0),
    [brands, brandProductCounts]
  );

  const brandNamesById = React.useMemo(
    () => Object.fromEntries(brands.map((b) => [b.id, b.name])),
    [brands]
  );
  const categoryNamesById = React.useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const rootCategories = React.useMemo(
    () => categories.filter((c) => c.parentId === null),
    [categories]
  );

  // Active filter chips
  const activeChips: { key: string; label: string; onClear: () => void }[] = [];
  if (mode === "search" && qParam) {
    activeChips.push({
      key: "q",
      label: `Search: "${qParam}"`,
      onClear: () => updateUrlParams({ q: null }),
    });
  }
  if (categoryParam) {
    const matchedCat = categories.find((c) => c.slug === categoryParam);
    activeChips.push({
      key: "category",
      label: `Category: ${matchedCat?.name ?? categoryParam}`,
      onClear: () => updateUrlParams({ category: null }),
    });
  }
  for (const brandId of selectedBrandIds) {
    const b = brands.find((item) => item.id === brandId);
    if (b) {
      activeChips.push({
        key: `brand-${b.id}`,
        label: b.name,
        onClear: () => toggleBrand(b),
      });
    }
  }
  if (minPriceParam || maxPriceParam) {
    const priceLabel =
      minPriceParam && maxPriceParam
        ? `$${minPriceParam} – $${maxPriceParam}`
        : minPriceParam
          ? `$${minPriceParam}+`
          : `Under $${maxPriceParam}`;
    activeChips.push({
      key: "price",
      label: `Price: ${priceLabel}`,
      onClear: () => updateUrlParams({ minPrice: null, maxPrice: null }),
    });
  }
  if (ratingParam) {
    activeChips.push({
      key: "rating",
      label: `${ratingParam}★ & up`,
      onClear: () => updateUrlParams({ rating: null }),
    });
  }
  if (inStockParam) {
    activeChips.push({
      key: "inStock",
      label: "In Stock Only",
      onClear: () => updateUrlParams({ inStock: null }),
    });
  }

  const activeFilterCount = activeChips.length;

  const filterPanelContent = (
    <div className="space-y-6">
      {/* Categories / Subcategories */}
      {mode === "search" ? (
        <div className="space-y-2.5">
          <p className="text-xs font-semibold tracking-wide text-zinc-900 uppercase">
            Categories
          </p>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => updateUrlParams({ category: null })}
              className={cn(
                "flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm transition-colors",
                !categoryParam
                  ? "bg-indigo-50 font-medium text-indigo-600"
                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              )}
            >
              <span>All Departments</span>
            </button>
            {rootCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() =>
                  updateUrlParams({
                    category: categoryParam === cat.slug ? null : cat.slug,
                  })
                }
                className={cn(
                  "flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm transition-colors",
                  categoryParam === cat.slug
                    ? "bg-indigo-50 font-medium text-indigo-600"
                    : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                )}
              >
                <span className="truncate">{cat.name}</span>
              </button>
            ))}
          </div>
        </div>
      ) : subcategories.length > 0 ? (
        <div className="space-y-2.5">
          <p className="text-xs font-semibold tracking-wide text-zinc-900 uppercase">
            Subcategories
          </p>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => updateUrlParams({ category: null })}
              className={cn(
                "flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm transition-colors",
                !categoryParam
                  ? "bg-indigo-50 font-medium text-indigo-600"
                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              )}
            >
              <span>All in Category</span>
            </button>
            {subcategories.map((sub) => (
              <div
                key={sub.id}
                className="flex items-center justify-between gap-1"
              >
                <button
                  type="button"
                  onClick={() =>
                    updateUrlParams({
                      category: categoryParam === sub.slug ? null : sub.slug,
                    })
                  }
                  className={cn(
                    "flex-1 truncate rounded-md px-2.5 py-1.5 text-left text-sm transition-colors",
                    categoryParam === sub.slug
                      ? "bg-indigo-50 font-medium text-indigo-600"
                      : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  )}
                >
                  {sub.name}
                </button>
                <Link
                  href={`/c/${sub.slug}`}
                  className="shrink-0 rounded px-1.5 py-1 text-[11px] font-medium text-zinc-400 transition-colors hover:text-indigo-600"
                  title={`Open ${sub.name} page`}
                >
                  Open
                </Link>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <Separator />

      {/* Brands */}
      {relevantBrands.length > 0 ? (
        <>
          <div className="space-y-2.5">
            <p className="text-xs font-semibold tracking-wide text-zinc-900 uppercase">
              Brands
            </p>
            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {relevantBrands.map((brand) => {
                const checked = selectedBrandIds.includes(brand.id);
                return (
                  <button
                    key={brand.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => toggleBrand(brand)}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-zinc-100"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={cn(
                          "flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
                          checked
                            ? "border-indigo-600 bg-indigo-600 text-white"
                            : "border-zinc-300 bg-white"
                        )}
                      >
                        {checked ? <Check className="size-3" /> : null}
                      </span>
                      <span
                        className={cn(
                          "truncate",
                          checked
                            ? "font-medium text-zinc-900"
                            : "text-zinc-600"
                        )}
                      >
                        {brand.name}
                      </span>
                    </span>
                    <span className="font-mono text-xs text-zinc-400">
                      {brandProductCounts[brand.id] ?? 0}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <Separator />
        </>
      ) : null}

      {/* Price Range */}
      <div className="space-y-3">
        <p className="text-xs font-semibold tracking-wide text-zinc-900 uppercase">
          Price Range
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {PRICE_PRESETS.map((preset) => {
            const isPresetActive =
              minPriceParam === preset.min && maxPriceParam === preset.max;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() =>
                  isPresetActive
                    ? applyPriceRange("", "")
                    : applyPriceRange(preset.min, preset.max)
                }
                className={cn(
                  "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                  isPresetActive
                    ? "border-indigo-600 bg-indigo-50 text-indigo-600"
                    : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            applyPriceRange(minPriceDraft, maxPriceDraft);
          }}
          className="flex items-center gap-2"
        >
          <Input
            type="number"
            min={0}
            placeholder="Min $"
            value={minPriceDraft}
            onChange={(e) =>
              setPriceDraft({
                key: priceKey,
                min: e.target.value,
                max: maxPriceDraft,
              })
            }
            aria-label="Minimum price in USD"
            className="h-8 bg-white font-mono text-xs"
          />
          <span className="text-xs text-zinc-400">–</span>
          <Input
            type="number"
            min={0}
            placeholder="Max $"
            value={maxPriceDraft}
            onChange={(e) =>
              setPriceDraft({
                key: priceKey,
                min: minPriceDraft,
                max: e.target.value,
              })
            }
            aria-label="Maximum price in USD"
            className="h-8 bg-white font-mono text-xs"
          />
          <Button
            type="submit"
            variant="outline"
            size="sm"
            className="h-8 px-2.5 text-xs"
          >
            Go
          </Button>
        </form>
      </div>

      <Separator />

      {/* Customer Rating */}
      <div className="space-y-2.5">
        <p className="text-xs font-semibold tracking-wide text-zinc-900 uppercase">
          Customer Rating
        </p>
        <div className="flex flex-wrap gap-1.5">
          {RATING_OPTIONS.map((option) => {
            const active = ratingParam === option.value;
            return (
              <button
                key={option.label}
                type="button"
                onClick={() =>
                  updateUrlParams({ rating: option.value || null })
                }
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  active
                    ? "border-indigo-600 bg-indigo-50 text-indigo-600"
                    : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
                )}
              >
                {option.value ? (
                  <Star className="size-3 fill-amber-400 text-amber-400" />
                ) : null}
                <span>{option.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <Separator />

      {/* Availability */}
      <div className="space-y-2.5">
        <p className="text-xs font-semibold tracking-wide text-zinc-900 uppercase">
          Availability
        </p>
        <button
          type="button"
          role="checkbox"
          aria-checked={inStockParam}
          onClick={() =>
            updateUrlParams({ inStock: inStockParam ? null : "true" })
          }
          className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-zinc-100"
        >
          <span
            className={cn(
              "flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
              inStockParam
                ? "border-indigo-600 bg-indigo-600 text-white"
                : "border-zinc-300 bg-white"
            )}
          >
            {inStockParam ? <Check className="size-3" /> : null}
          </span>
          <span
            className={cn(
              inStockParam ? "font-medium text-zinc-900" : "text-zinc-600"
            )}
          >
            In Stock Only
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-8 lg:flex-row">
      {/* Desktop Sticky Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">
        <div className="sticky top-24 rounded-lg border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-900">Filters</h2>
            {activeFilterCount > 0 ? (
              <button
                type="button"
                onClick={resetAllFilters}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
              >
                Clear all
              </button>
            ) : null}
          </div>
          {filterPanelContent}
        </div>
      </aside>

      {/* Right Results Area */}
      <div className="min-w-0 flex-1 space-y-5">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white px-4 py-3 shadow-xs">
          <div className="flex items-center gap-3">
            <Sheet open={mobileFiltersOpen} onOpenChange={setMobileFiltersOpen}>
              <SheetTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="lg:hidden"
                >
                  <SlidersHorizontal className="size-3.5 text-zinc-600" />
                  <span>Filters</span>
                  {activeFilterCount > 0 ? (
                    <span className="ml-0.5 inline-flex size-5 items-center justify-center rounded-full bg-indigo-600 font-mono text-[11px] font-semibold text-white">
                      {activeFilterCount}
                    </span>
                  ) : null}
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                className="w-80 overflow-y-auto bg-white p-5 sm:max-w-sm"
              >
                <SheetHeader className="px-0 pt-0 pb-4 text-left">
                  <SheetTitle className="text-base font-semibold text-zinc-900">
                    Filter Products
                  </SheetTitle>
                  <SheetDescription className="text-xs text-zinc-500">
                    Narrow results by category, brand, price, rating, and stock.
                  </SheetDescription>
                </SheetHeader>
                {filterPanelContent}
              </SheetContent>
            </Sheet>

            <p className="text-sm text-zinc-600">
              Showing{" "}
              <span className="font-mono font-semibold text-zinc-900">
                {products.length}
              </span>{" "}
              {products.length === 1 ? "product" : "products"}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden text-xs font-medium text-zinc-500 sm:inline">
              Sort by
            </span>
            <Select
              value={validSort}
              onValueChange={(value) =>
                updateUrlParams({
                  sort: value === "featured" ? null : value,
                })
              }
            >
              <SelectTrigger
                aria-label="Sort products"
                className="h-9 min-w-44 border-zinc-200 bg-white text-sm text-zinc-900"
              >
                <SelectValue placeholder="Sort by" />
              </SelectTrigger>
              <SelectContent align="end" className="bg-white">
                {SORT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Active Filter Dismiss Chips */}
        {activeChips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onClear}
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-700 shadow-2xs transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
              >
                <span>{chip.label}</span>
                <X className="size-3" />
              </button>
            ))}
            <button
              type="button"
              onClick={resetAllFilters}
              className="px-2 py-1 text-xs font-medium text-indigo-600 transition-colors hover:text-indigo-700"
            >
              Clear all
            </button>
          </div>
        ) : null}

        {/* Product Grid / Updating Skeleton / Empty State */}
        {isUpdating ? (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: Math.max(3, Math.min(6, products.length || 6)) }).map(
              (_, index) => (
                <div
                  key={index}
                  className="overflow-hidden rounded-lg border border-zinc-200 bg-white p-4"
                >
                  <Skeleton className="aspect-[4/3] w-full rounded-md" />
                  <Skeleton className="mt-4 h-3 w-24" />
                  <Skeleton className="mt-2 h-4 w-full" />
                  <Skeleton className="mt-2 h-4 w-2/3" />
                  <Skeleton className="mt-4 h-9 w-full rounded-lg" />
                </div>
              )
            )}
          </div>
        ) : products.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
            <div className="flex size-12 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
              <SearchX className="size-5" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-zinc-900">
              No products match your current filters
            </h3>
            <p className="mt-1.5 max-w-md text-sm text-zinc-600">
              Try broadening your price range, clearing brand selections, or
              resetting all active filters.
            </p>
            <Button onClick={resetIncludingQuery} className="mt-6">
              Reset Filters
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {products.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                brandName={brandNamesById[product.brandId]}
                categoryLabel={categoryNamesById[product.categoryId]}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

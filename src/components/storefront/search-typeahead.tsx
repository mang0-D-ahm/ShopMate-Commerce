"use client";

import { cn } from "cn";
import { ArrowRight, Search, Tag, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Input } from "@/components/ui/input";
import { BRANDS } from "@/data/mock-catalog";
import { apiGet, IS_API_MODE } from "@/lib/api-client";
import { mockApi, type SearchTypeaheadResult } from "@/lib/api-mock";
import type { Category, Product } from "@/types/commerce";
import { formatMoney } from "@/lib/format";

interface SearchTypeaheadProps {
  initialQuery?: string;
  placeholder?: string;
  autoFocus?: boolean;
  onNavigate?: () => void;
  className?: string;
}

const EMPTY_RESULTS: SearchTypeaheadResult = {
  products: [],
  categories: [],
  totalProducts: 0,
};

export function SearchTypeahead({
  initialQuery = "",
  placeholder = "Search headphones, stoneware, merino, SKU...",
  autoFocus = false,
  onNavigate,
  className,
}: SearchTypeaheadProps) {
  const router = useRouter();
  const [query, setQuery] = React.useState(initialQuery);
  const [isOpen, setIsOpen] = React.useState(false);
  const [results, setResults] =
    React.useState<SearchTypeaheadResult>(EMPTY_RESULTS);
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  React.useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      let next: SearchTypeaheadResult;
      if (IS_API_MODE) {
        try {
          const [prodRes, catsRes] = await Promise.all([
            apiGet<{
              items: Array<
                Omit<Product, "variants" | "description" | "specs"> & {
                  defaultVariant?: Product["variants"][number] | null;
                }
              >;
              total: number;
            }>(`/v1/store/products?q=${encodeURIComponent(trimmed)}&page_size=5`, {
              realm: "customer",
            }),
            apiGet<Category[]>("/v1/store/categories", { realm: "customer" }),
          ]);
          const qLower = trimmed.toLowerCase();
          next = {
            products: (prodRes.items ?? []).slice(0, 5).map((item) => ({
              ...item,
              description: item.shortDesc,
              specs: {},
              variants: item.defaultVariant ? [item.defaultVariant] : [],
            })),
            categories: catsRes
              .filter(
                (c) =>
                  c.name.toLowerCase().includes(qLower) ||
                  c.slug.toLowerCase().includes(qLower)
              )
              .slice(0, 3),
            totalProducts: prodRes.total ?? 0,
          };
        } catch {
          next = await mockApi.store.searchProducts(trimmed, 5);
        }
      } else {
        next = await mockApi.store.searchProducts(trimmed, 5);
      }
      if (!cancelled) {
        setResults(next);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    setQuery(value);
    if (!value.trim()) {
      setResults(EMPTY_RESULTS);
      setIsOpen(false);
    } else {
      setIsOpen(true);
    }
  };

  const submitSearch = (event?: React.FormEvent) => {
    event?.preventDefault();
    const trimmed = query.trim();
    setIsOpen(false);
    onNavigate?.();
    if (trimmed) {
      router.push(`/search?q=${encodeURIComponent(trimmed)}`);
    } else {
      router.push("/search");
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setIsOpen(false);
    }
  };

  const trimmedQuery = query.trim();
  const showDropdown = isOpen && trimmedQuery.length > 0;

  return (
    <div ref={containerRef} className={cn("relative w-full", className)}>
      <form onSubmit={submitSearch} role="search" className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-400" />
        <Input
          type="search"
          value={query}
          onChange={handleChange}
          onFocus={() => {
            if (trimmedQuery.length > 0) {
              setIsOpen(true);
            }
          }}
          onKeyDown={handleKeyDown}
          autoFocus={autoFocus}
          placeholder={placeholder}
          aria-label="Search ShopMate catalog"
          className="h-11 rounded-lg border-zinc-200 bg-white pr-20 pl-10 text-sm text-zinc-900 placeholder:text-zinc-400 focus-visible:border-indigo-600 focus-visible:ring-indigo-600/20"
        />
        {query.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setResults(EMPTY_RESULTS);
              setIsOpen(false);
            }}
            aria-label="Clear search query"
            className="absolute top-1/2 right-11 -translate-y-1/2 rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
        <button
          type="submit"
          aria-label="Submit search"
          className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-md bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-700"
        >
          Go
        </button>
      </form>

      {showDropdown ? (
        <div
          role="region"
          aria-label="Search suggestions"
          className="absolute top-full right-0 left-0 z-50 mt-2 overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-md"
        >
          {results.categories.length > 0 ? (
            <div className="border-b border-zinc-200/80 px-4 py-3">
              <p className="mb-2 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
                Categories
              </p>
              <div className="flex flex-wrap gap-1.5">
                {results.categories.map((category) => (
                  <Link
                    key={category.id}
                    href={`/c/${category.slug}`}
                    onClick={() => {
                      setIsOpen(false);
                      onNavigate?.();
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-700 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600"
                  >
                    <Tag className="size-3 text-zinc-400" />
                    <span>{category.name}</span>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          <div className="divide-y divide-zinc-100">
            {results.products.length > 0 ? (
              results.products.map((product) => {
                const primaryImage =
                  product.images.find((img) => img.isPrimary) ??
                  product.images[0];
                const defaultVariant =
                  product.variants.find((v) => v.isDefault) ??
                  product.variants[0];
                const brandName =
                  BRANDS.find((b) => b.id === product.brandId)?.name ??
                  "ShopMate";

                return (
                  <Link
                    key={product.id}
                    href={`/p/${product.slug}`}
                    onClick={() => {
                      setIsOpen(false);
                      onNavigate?.();
                    }}
                    className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-zinc-50"
                  >
                    <div className="relative size-11 shrink-0 overflow-hidden rounded-md border border-zinc-200 bg-zinc-100">
                      {primaryImage ? (
                        <Image
                          src={primaryImage.url}
                          alt={product.name}
                          fill
                          sizes="44px"
                          className="object-cover"
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-zinc-900">
                        {product.name}
                      </p>
                      <p className="truncate text-xs text-zinc-500">
                        {brandName}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-semibold text-zinc-900">
                      {formatMoney(defaultVariant?.priceCents ?? 0)}
                    </span>
                  </Link>
                );
              })
            ) : (
              <div className="px-4 py-5 text-center text-sm text-zinc-500">
                No instant product matches for &ldquo;{trimmedQuery}&rdquo;.
              </div>
            )}
          </div>

          <Link
            href={`/search?q=${encodeURIComponent(trimmedQuery)}`}
            onClick={() => {
              setIsOpen(false);
              onNavigate?.();
            }}
            className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50 px-4 py-2.5 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-50/60 hover:text-indigo-700"
          >
            <span>
              View all results for &ldquo;{trimmedQuery}&rdquo; (
              {results.totalProducts})
            </span>
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
      ) : null}
    </div>
  );
}

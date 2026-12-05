"use client";

import { cn } from "cn";
import {
  ChevronDown,
  HelpCircle,
  PackageSearch,
  Search,
  User,
  X,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FaqItem } from "@/types/commerce";

interface FaqClientProps {
  faqs: FaqItem[];
}

export function FaqClient({ faqs }: FaqClientProps) {
  const [searchQuery, setSearchQuery] = React.useState("");
  const [selectedCategory, setSelectedCategory] = React.useState<string>("All");
  const [openIds, setOpenIds] = React.useState<string[]>(() =>
    faqs[0] ? [faqs[0].id] : []
  );

  const categories = React.useMemo(() => {
    const unique = Array.from(new Set(faqs.map((item) => item.category)));
    return ["All", ...unique];
  }, [faqs]);

  const filteredFaqs = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return faqs.filter((item) => {
      if (selectedCategory !== "All" && item.category !== selectedCategory) {
        return false;
      }
      if (q) {
        const haystack =
          `${item.question} ${item.answer} ${item.category}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [faqs, searchQuery, selectedCategory]);

  const toggleItem = (id: string) => {
    setOpenIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      {/* Filter Controls */}
      <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-400" />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search shipping, returns, order tracking, payments..."
            aria-label="Search frequently asked questions"
            className="h-11 bg-white pr-10 pl-10"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear FAQ search"
              className="absolute top-1/2 right-3 -translate-y-1/2 rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {categories.map((category) => {
            const active = selectedCategory === category;
            return (
              <button
                key={category}
                type="button"
                onClick={() => setSelectedCategory(category)}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                    : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-300 hover:bg-zinc-100"
                )}
              >
                {category}
              </button>
            );
          })}
        </div>
      </div>

      {/* FAQ Accordion List or Empty State */}
      {filteredFaqs.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white px-6 py-14 text-center shadow-sm">
          <div className="flex size-12 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
            <HelpCircle className="size-5" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-zinc-900">
            No matching questions found
          </h2>
          <p className="mt-1.5 max-w-sm text-sm text-zinc-600">
            Try clearing your search filter or choosing another FAQ category.
          </p>
          <Button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setSelectedCategory("All");
            }}
            className="mt-5 bg-indigo-600 text-white hover:bg-indigo-700"
          >
            Clear Search
          </Button>
        </div>
      ) : (
        <div className="divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
          {filteredFaqs.map((item) => {
            const isOpen = openIds.includes(item.id);
            return (
              <div key={item.id}>
                <button
                  type="button"
                  onClick={() => toggleItem(item.id)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left transition-colors hover:bg-zinc-50/80"
                >
                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold tracking-wide text-indigo-600 uppercase">
                      {item.category}
                    </span>
                    <p className="text-sm font-semibold text-zinc-900 sm:text-base">
                      {item.question}
                    </p>
                  </div>
                  <ChevronDown
                    className={cn(
                      "size-4 shrink-0 text-zinc-500 transition-transform duration-200",
                      isOpen && "rotate-180 text-indigo-600"
                    )}
                  />
                </button>
                {isOpen ? (
                  <div className="px-6 pb-5 text-sm leading-relaxed text-zinc-600">
                    {item.answer}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {/* Still Have Questions Card */}
      <div className="flex flex-col items-start justify-between gap-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:p-7">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-zinc-900">
            Still have questions?
          </h2>
          <p className="text-sm text-zinc-600">
            Check live shipment updates or open a support ticket in your
            account.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Button
            asChild
            variant="outline"
            className="border-zinc-200 bg-white text-zinc-900 hover:bg-zinc-50"
          >
            <Link href="/track">
              <PackageSearch className="size-4 text-indigo-600" />
              <span>Track an Order</span>
            </Link>
          </Button>
          <Button
            asChild
            className="bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <Link href="/account">
              <User className="size-4" />
              <span>Customer Portal</span>
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

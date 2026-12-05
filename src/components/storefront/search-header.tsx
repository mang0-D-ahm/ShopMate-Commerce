"use client";

import { useSearchParams } from "next/navigation";
import { SearchTypeahead } from "./search-typeahead";

export function SearchHeader() {
  const searchParams = useSearchParams();
  const query = searchParams.get("q")?.trim() ?? "";

  return (
    <section className="border-b border-zinc-200 bg-white py-8 sm:py-10">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl space-y-4">
          <p className="text-xs font-semibold tracking-wide text-indigo-600 uppercase">
            ShopMate Catalog
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl">
            {query ? (
              <>
                Search results for{" "}
                <span className="text-indigo-600">&ldquo;{query}&rdquo;</span>
              </>
            ) : (
              "Shop All Products"
            )}
          </h1>
          <SearchTypeahead key={query} initialQuery={query} />
        </div>
      </div>
    </section>
  );
}

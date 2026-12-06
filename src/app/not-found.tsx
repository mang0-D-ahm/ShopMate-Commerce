import { ArrowLeft, Compass, Home, PackageSearch, Truck } from "lucide-react";
import Link from "next/link";
import { BrandLogo } from "@/components/storefront/brand-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-zinc-50">
      <header className="h-16 border-b border-zinc-200 bg-white">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <BrandLogo />
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 transition-colors hover:text-zinc-900"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Storefront</span>
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm sm:p-10">
          <div className="mx-auto flex size-14 items-center justify-center rounded-full border border-indigo-200 bg-indigo-50 text-indigo-600">
            <Compass className="size-6" />
          </div>

          <Badge
            variant="outline"
            className="mt-5 border-zinc-200 bg-zinc-50 font-mono text-xs font-medium text-zinc-700"
          >
            404 · Page Not Found
          </Badge>

          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-900">
            We couldn&apos;t find that page
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            The product, category, or portal route you requested may have moved,
            been archived, or had a mistyped URL.
          </p>

          <div className="mt-7 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <Button
              asChild
              className="bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <Link href="/">
                <Home className="size-4" />
                <span>Storefront Home</span>
              </Link>
            </Button>
            <Button
              asChild
              variant="outline"
              className="border-zinc-200 text-zinc-700 hover:text-zinc-900"
            >
              <Link href="/search">
                <PackageSearch className="size-4" />
                <span>Browse Catalog</span>
              </Link>
            </Button>
            <Button
              asChild
              variant="outline"
              className="border-zinc-200 text-zinc-700 hover:text-zinc-900"
            >
              <Link href="/track">
                <Truck className="size-4" />
                <span>Track an Order</span>
              </Link>
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}

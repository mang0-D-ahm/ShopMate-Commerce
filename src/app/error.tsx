"use client";

import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import Link from "next/link";
import { BrandLogo } from "@/components/storefront/brand-logo";
import { Button } from "@/components/ui/button";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-zinc-50">
      <header className="h-16 border-b border-zinc-200 bg-white">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <BrandLogo />
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-rose-200 bg-rose-50 text-rose-600">
            <AlertTriangle className="size-5" />
          </div>

          <h1 className="mt-4 text-xl font-semibold text-zinc-900">
            Something went wrong
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            An unexpected error interrupted this view. Your cart and demo store
            data remain safely saved locally.
          </p>

          {error.digest ? (
            <p className="mt-3 font-mono text-xs text-zinc-400">
              Ref: {error.digest}
            </p>
          ) : null}

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Button
              type="button"
              onClick={() => reset()}
              className="gap-1.5 bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <RotateCcw className="size-4" />
              <span>Try Again</span>
            </Button>
            <Button
              asChild
              variant="outline"
              className="gap-1.5 border-zinc-200 text-zinc-700"
            >
              <Link href="/">
                <Home className="size-4" />
                <span>Return Home</span>
              </Link>
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}

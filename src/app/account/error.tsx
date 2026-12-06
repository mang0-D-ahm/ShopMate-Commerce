"use client";

import { AlertTriangle, Home, LayoutDashboard, RotateCcw } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function AccountError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
      <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-rose-200 bg-rose-50 text-rose-600">
        <AlertTriangle className="size-5" />
      </div>

      <h1 className="mt-4 text-xl font-semibold text-zinc-900">
        Unable to load customer view
      </h1>
      <p className="mt-2 text-sm text-zinc-600">
        Something interrupted this Customer Portal section. Retry below or head
        back to your Account Overview.
      </p>

      {error.digest ? (
        <p className="mt-3 font-mono text-xs text-zinc-400">
          Ref: {error.digest}
        </p>
      ) : null}

      <div className="mt-6 flex flex-wrap justify-center gap-2.5">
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
          <Link href="/account">
            <LayoutDashboard className="size-4" />
            <span>Account Overview</span>
          </Link>
        </Button>
        <Button
          asChild
          variant="ghost"
          className="gap-1.5 text-zinc-600 hover:text-zinc-900"
        >
          <Link href="/">
            <Home className="size-4" />
            <span>Storefront</span>
          </Link>
        </Button>
      </div>
    </div>
  );
}

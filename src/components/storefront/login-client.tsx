"use client";

import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/context/auth-context";
import { useCart } from "@/context/cart-context";
import { DEMO_CREDENTIALS } from "@/data/mock-db";

export function LoginSkeleton() {
  return (
    <div className="mx-auto w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 shadow-sm">
      <div className="space-y-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-64" />
      </div>
      <div className="mt-6 space-y-4">
        <Skeleton className="h-10 w-full rounded-lg" />
        <Skeleton className="h-10 w-full rounded-lg" />
        <Skeleton className="h-10 w-full rounded-lg" />
      </div>
    </div>
  );
}

export function LoginClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { loginCustomer } = useAuth();
  const { items, mergeCartItems } = useCart();

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const rawNext = searchParams.get("next") ?? "";
  const safeNext =
    rawNext.startsWith("/") && !rawNext.startsWith("//")
      ? rawNext
      : "/account";

  const handleDemoFill = () => {
    setEmail(DEMO_CREDENTIALS.customer.email);
    setPassword(DEMO_CREDENTIALS.customer.password);
    setError(null);
    toast.info("Demo customer credentials filled");
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError(null);

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Please enter a valid email address.");
      return;
    }
    if (!password) {
      setError("Please enter your password.");
      return;
    }

    setIsSubmitting(true);
    const result = await loginCustomer(email, password);
    if (!result.ok) {
      setIsSubmitting(false);
      setError(result.error);
      return;
    }

    if (items.length > 0) {
      await mergeCartItems(items);
    }

    toast.success(`Welcome back, ${result.user.fullName}!`, {
      description:
        items.length > 0
          ? `Signed in and synced ${items.length} cart item(s).`
          : "You are now signed in to your ShopMate account.",
    });
    setIsSubmitting(false);
    router.push(safeNext);
  };

  return (
    <div className="mx-auto w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 shadow-sm">
      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-indigo-600 uppercase">
          <Lock className="size-3.5" />
          <span>Customer Sign In</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Welcome back
        </h1>
        <p className="text-sm text-zinc-600">
          Sign in to view orders, saved items, and manage returns.
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label
            htmlFor="login-email"
            className="text-xs font-medium text-zinc-700"
          >
            Email Address
          </label>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError(null);
            }}
            placeholder="customer@example.com"
            className="h-10 bg-white"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="login-password"
              className="text-xs font-medium text-zinc-700"
            >
              Password
            </label>
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Enter your password"
              className="h-10 bg-white pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-zinc-400 transition-colors hover:text-zinc-700"
            >
              {showPassword ? (
                <EyeOff className="size-4" />
              ) : (
                <Eye className="size-4" />
              )}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting}
          className="h-10 w-full bg-indigo-600 text-sm font-medium text-white hover:bg-indigo-700"
        >
          <span>{isSubmitting ? "Signing In..." : "Sign In"}</span>
          <ArrowRight className="size-4" />
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleDemoFill}
          className="w-full border-zinc-200 text-xs text-zinc-700 hover:bg-zinc-50"
        >
          <Sparkles className="size-3.5 text-indigo-600" />
          <span>Demo Customer Fill (customer@example.com)</span>
        </Button>
      </form>

      <Separator className="my-6" />

      <div className="space-y-3 text-center text-xs">
        <p className="text-zinc-600">
          New to ShopMate?{" "}
          <Link
            href="/register"
            className="font-semibold text-indigo-600 hover:text-indigo-700"
          >
            Create an account
          </Link>
        </p>
        <p>
          <Link
            href="/admin/login"
            className="font-medium text-zinc-500 transition-colors hover:text-zinc-900"
          >
            Staff member? Sign in to Admin Portal →
          </Link>
        </p>
      </div>
    </div>
  );
}

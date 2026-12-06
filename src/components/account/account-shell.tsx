"use client";

import { cn } from "cn";
import {
  ArrowLeft,
  Heart,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  LogOut,
  MapPin,
  Menu,
  Package,
  RotateCcw,
  ShieldAlert,
  Star,
  UserCog,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";
import { AccountSupportDrawer } from "@/components/account/account-support-drawer";
import { BrandLogo } from "@/components/storefront/brand-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { useAuth } from "@/context/auth-context";
import { useIsHydrated } from "@/hooks/use-hydrated";

const ACCOUNT_NAV_ITEMS = [
  { label: "Overview", href: "/account", icon: LayoutDashboard, exact: true },
  { label: "Orders", href: "/account/orders", icon: Package, exact: false },
  { label: "Returns", href: "/account/returns", icon: RotateCcw, exact: false },
  { label: "Wishlist", href: "/account/wishlist", icon: Heart, exact: false },
  { label: "Addresses", href: "/account/addresses", icon: MapPin, exact: false },
  { label: "Reviews", href: "/account/reviews", icon: Star, exact: false },
  {
    label: "Support Tickets",
    href: "/account/tickets",
    icon: LifeBuoy,
    exact: false,
  },
  {
    label: "Profile & Privacy",
    href: "/account/profile",
    icon: UserCog,
    exact: false,
  },
] as const;

export function AccountShellSkeleton() {
  return (
    <div className="min-h-screen bg-zinc-50">
      <header className="h-16 border-b border-zinc-200 bg-white">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Skeleton className="h-8 w-44" />
          <Skeleton className="h-8 w-56" />
        </div>
      </header>
      <div className="mx-auto flex max-w-7xl gap-8 px-4 py-8 sm:px-6 lg:px-8">
        <aside className="hidden w-60 shrink-0 lg:block">
          <Skeleton className="h-96 w-full rounded-xl" />
        </aside>
        <main className="min-w-0 flex-1 space-y-6">
          <Skeleton className="h-24 w-full rounded-xl" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
          <Skeleton className="h-72 w-full rounded-xl" />
        </main>
      </div>
    </div>
  );
}

export function AccountShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isHydrated = useIsHydrated();
  const { currentUser, isAuthLoading, logout } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);

  const isNavActive = (href: string, exact: boolean) => {
    if (exact) return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  if (!isHydrated || isAuthLoading) {
    return <AccountShellSkeleton />;
  }

  // Gate 1: Unauthenticated user -> Sign-in prompt
  if (!currentUser) {
    const nextPath = pathname.startsWith("/account") ? pathname : "/account";
    return (
      <div className="flex min-h-screen flex-col bg-zinc-50">
        <header className="h-16 border-b border-zinc-200 bg-white">
          <div className="mx-auto flex h-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <BrandLogo />
              <Badge
                variant="outline"
                className="border-indigo-200 bg-indigo-50 text-[11px] font-medium text-indigo-700"
              >
                Customer Portal
              </Badge>
            </div>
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
          <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-indigo-200 bg-indigo-50 text-indigo-600">
              <Lock className="size-5" />
            </div>
            <h1 className="mt-4 text-xl font-semibold text-zinc-900">
              Sign in to access your ShopMate Account
            </h1>
            <p className="mt-2 text-sm text-zinc-600">
              View your orders, track shipments, request returns, and manage
              your saved addresses.
            </p>
            <div className="mt-6 space-y-3">
              <Button
                asChild
                size="lg"
                className="h-10 w-full bg-indigo-600 text-white hover:bg-indigo-700"
              >
                <Link href={`/login?next=${encodeURIComponent(nextPath)}`}>
                  Sign In to Customer Portal
                </Link>
              </Button>
              <Link
                href="/"
                className="block text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-900"
              >
                ← Return to Storefront
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Gate 2: Staff realm separation -> Block Customer Portal
  if (currentUser.userType === "staff") {
    return (
      <div className="flex min-h-screen flex-col bg-zinc-50">
        <header className="h-16 border-b border-zinc-200 bg-white">
          <div className="mx-auto flex h-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <BrandLogo />
              <Badge
                variant="outline"
                className="border-indigo-200 bg-indigo-50 text-[11px] font-medium text-indigo-700"
              >
                Customer Portal
              </Badge>
            </div>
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
          <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-700">
              <ShieldAlert className="size-5" />
            </div>
            <h1 className="mt-4 text-xl font-semibold text-zinc-900">
              Staff sessions cannot access the Customer Portal
            </h1>
            <p className="mt-2 text-sm text-zinc-600">
              You are currently signed in as{" "}
              <strong className="font-medium text-zinc-900">
                {currentUser.email}
              </strong>{" "}
              ({currentUser.staffRole ?? "staff"}). Switch to a customer account
              or return to the Admin Portal.
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <Button
                asChild
                size="lg"
                className="h-10 w-full bg-indigo-600 text-white hover:bg-indigo-700"
              >
                <Link href="/admin">Go to Admin Portal</Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  await logout();
                  router.push("/login?next=/account");
                }}
                className="h-10 w-full border-zinc-200"
              >
                Sign Out &amp; Switch Account
              </Button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const navLinksMarkup = (onItemClick?: () => void) => (
    <nav aria-label="Customer Portal Navigation" className="space-y-1">
      {ACCOUNT_NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = isNavActive(item.href, item.exact);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onItemClick}
            className={cn(
              "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-indigo-50 text-indigo-600"
                : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            )}
          >
            <Icon
              className={cn(
                "size-4 shrink-0",
                active ? "text-indigo-600" : "text-zinc-400"
              )}
            />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-zinc-50">
      {/* Top Portal Bar */}
      <header className="sticky top-0 z-40 h-16 border-b border-zinc-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Open account navigation"
                  className="lg:hidden text-zinc-700 hover:bg-zinc-100"
                >
                  <Menu className="size-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 bg-white p-0">
                <SheetHeader className="border-b border-zinc-200 px-5 py-4 text-left">
                  <SheetTitle className="flex items-center gap-2">
                    <BrandLogo />
                  </SheetTitle>
                  <SheetDescription className="text-xs text-zinc-500">
                    Customer Portal Navigation
                  </SheetDescription>
                </SheetHeader>
                <div className="space-y-4 p-4">
                  {navLinksMarkup(() => setMobileNavOpen(false))}
                  <Separator />
                  <Link
                    href="/"
                    onClick={() => setMobileNavOpen(false)}
                    className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <ArrowLeft className="size-4 text-zinc-400" />
                    <span>Back to Storefront</span>
                  </Link>
                </div>
              </SheetContent>
            </Sheet>

            <BrandLogo />
            <Badge
              variant="outline"
              className="hidden border-indigo-200 bg-indigo-50 text-[11px] font-medium text-indigo-700 sm:inline-flex"
            >
              Customer Portal
            </Badge>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <AccountSupportDrawer />

            <Link
              href="/"
              className="hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 sm:inline-flex"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to Storefront</span>
            </Link>

            <div className="hidden items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 md:flex">
              <span className="text-xs font-medium text-zinc-900">
                {currentUser.fullName}
              </span>
              <span className="text-zinc-300">·</span>
              <span className="font-mono text-[11px] text-zinc-500">
                {currentUser.email}
              </span>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={async () => {
                await logout();
                router.push("/");
              }}
              className="border-zinc-200 text-xs text-zinc-700 hover:bg-zinc-100"
            >
              <LogOut className="size-3.5" />
              <span>Sign Out</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Main Portal Body */}
      <div className="mx-auto flex max-w-7xl gap-8 px-4 py-8 sm:px-6 lg:px-8">
        {/* Desktop Sidebar */}
        <aside className="hidden w-60 shrink-0 lg:block">
          <div className="sticky top-24 rounded-xl border border-zinc-200 bg-white p-3 shadow-sm">
            {navLinksMarkup()}
          </div>
        </aside>

        {/* Active Portal Content */}
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}

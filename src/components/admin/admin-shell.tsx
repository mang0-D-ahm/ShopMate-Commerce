"use client";

import { cn } from "cn";
import {
  ArrowLeft,
  ArrowUpRight,
  Lock,
  LogOut,
  Menu,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { AdminOpsCopilotDrawer } from "@/components/admin/admin-ops-copilot-drawer";
import { CommandPalette } from "@/components/admin/command-palette";
import { BrandLogo } from "@/components/storefront/brand-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { ADMIN_NAV_GROUPS } from "@/lib/admin-nav";
import { IS_API_MODE } from "@/lib/api-client";
import {
  hasAdminAreaPermission,
  STAFF_ROLE_LIST,
  STAFF_ROLE_META,
} from "@/lib/commerce-rules";
import type { StaffRole } from "@/types/commerce";

export function AdminShellSkeleton() {
  return (
    <div className="flex min-h-screen bg-zinc-50">
      <aside className="hidden w-64 shrink-0 border-r border-zinc-200 bg-white p-4 lg:block">
        <Skeleton className="h-8 w-40" />
        <div className="mt-6 space-y-2">
          <Skeleton className="h-8 w-full rounded-md" />
          <Skeleton className="h-8 w-full rounded-md" />
          <Skeleton className="h-8 w-full rounded-md" />
          <Skeleton className="h-8 w-full rounded-md" />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-zinc-200 bg-white px-6">
          <Skeleton className="h-9 w-72 rounded-lg" />
          <Skeleton className="h-8 w-64 rounded-lg" />
        </header>
        <main className="flex-1 space-y-6 p-6">
          <Skeleton className="h-24 w-full rounded-xl" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
          <Skeleton className="h-80 w-full rounded-xl" />
        </main>
      </div>
    </div>
  );
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isHydrated = useIsHydrated();
  const { currentUser, isAuthLoading, switchStaffRole, logout } = useAuth();

  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [commandOpen, setCommandOpen] = React.useState(false);

  // Global Cmd+K / Ctrl+K shortcut for staff sessions
  React.useEffect(() => {
    if (!isHydrated || !currentUser || currentUser.userType !== "staff") {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isHydrated, currentUser]);

  if (!isHydrated || isAuthLoading) {
    return <AdminShellSkeleton />;
  }

  // Gate 1: Unauthenticated -> Staff authentication required card
  if (!currentUser) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-12">
        <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-indigo-200 bg-indigo-50 text-indigo-600">
            <Lock className="size-5" />
          </div>
          <h1 className="mt-4 text-xl font-semibold text-zinc-900">
            Staff authentication required
          </h1>
          <p className="mt-2 text-sm text-zinc-600">
            Sign in with your verified ShopMate staff credentials and 6-digit
            MFA code to access Operations, Catalog, and Analytics.
          </p>
          <div className="mt-6 space-y-3">
            <Button
              asChild
              size="lg"
              className="h-10 w-full bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <Link href="/admin/login">Sign In to Staff Portal</Link>
            </Button>
            <Link
              href="/"
              className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-900"
            >
              <ArrowLeft className="size-3.5" />
              <span>Return to Storefront</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Gate 2: Strict Realm Separation -> Block Customer Accounts
  if (currentUser.userType === "customer") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-12">
        <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-700">
            <ShieldAlert className="size-5" />
          </div>
          <h1 className="mt-4 text-xl font-semibold text-zinc-900">
            Customer accounts cannot access the Admin Portal
          </h1>
          <p className="mt-2 text-sm text-zinc-600">
            You are currently signed in as customer{" "}
            <strong className="font-medium text-zinc-900">
              {currentUser.email}
            </strong>
            . Customer and staff sessions are strictly separated.
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <Button
              asChild
              size="lg"
              className="h-10 w-full bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <Link href="/account">Go to Customer Portal</Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                await logout();
                router.push("/admin/login");
              }}
              className="h-10 w-full border-zinc-200"
            >
              Sign Out &amp; Switch to Staff
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const activeRole: StaffRole = currentUser.staffRole ?? "super_admin";
  const roleMeta = STAFF_ROLE_META[activeRole];

  const isNavActive = (href: string, exact?: boolean) => {
    if (exact) return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const handleRoleSwitch = (nextRole: string) => {
    if (IS_API_MODE) {
      toast.info("RBAC enforced by backend session in live API mode");
      return;
    }
    const typed = nextRole as StaffRole;
    const result = switchStaffRole(typed);
    if (result.ok) {
      toast.info(`Previewing role: ${STAFF_ROLE_META[typed].label}`, {
        description: STAFF_ROLE_META[typed].description,
      });
    }
  };

  const handleSignOut = async () => {
    await logout();
    toast.info("Signed out of Admin Portal");
    router.push("/admin/login");
  };

  const renderSidebarNav = (onNavigate?: () => void) => (
    <nav aria-label="Admin Portal Navigation" className="space-y-5 px-3 py-4">
      {ADMIN_NAV_GROUPS.map((group) => {
        const visibleItems = group.items.filter((item) =>
          hasAdminAreaPermission(activeRole, item.area)
        );
        if (visibleItems.length === 0) return null;

        return (
          <div key={group.title} className="space-y-1">
            <p className="px-2.5 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
              {group.title}
            </p>
            <div className="space-y-0.5">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item.href, item.exact);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    className={cn(
                      "flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors",
                      active
                        ? "bg-indigo-50 text-indigo-700"
                        : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                    )}
                  >
                    <Icon
                      className={cn(
                        "size-4 shrink-0",
                        active ? "text-indigo-600" : "text-zinc-400"
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-zinc-50 text-zinc-900">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-zinc-200 bg-white lg:flex">
        <div className="flex h-14 items-center justify-between border-b border-zinc-200 px-4">
          <div className="flex items-center gap-2">
            <BrandLogo href="/admin" />
          </div>
          <Badge
            variant="outline"
            className="border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700"
          >
            Admin
          </Badge>
        </div>

        <div className="flex-1 overflow-y-auto">{renderSidebarNav()}</div>

        <div className="border-t border-zinc-200 p-3">
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-zinc-500">
              Active Permission Scope
            </p>
            <p className="mt-0.5 text-xs font-semibold text-zinc-900">
              {roleMeta.label}
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Top Header Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-zinc-200 bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* Mobile / Tablet Nav Trigger */}
            <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
              <SheetTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label="Open admin menu"
                  className="border-zinc-200 lg:hidden"
                >
                  <Menu className="size-4" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 p-0">
                <SheetHeader className="flex h-14 flex-row items-center justify-between border-b border-zinc-200 px-4 py-0">
                  <div className="flex items-center gap-2">
                    <SheetTitle className="sr-only">
                      ShopMate Admin Navigation
                    </SheetTitle>
                    <SheetDescription className="sr-only">
                      Navigate between ShopMate operations workspaces.
                    </SheetDescription>
                    <BrandLogo href="/admin" />
                    <Badge
                      variant="outline"
                      className="border-indigo-200 bg-indigo-50 text-[10px] font-semibold text-indigo-700"
                    >
                      Admin
                    </Badge>
                  </div>
                </SheetHeader>
                <div className="overflow-y-auto">
                  {renderSidebarNav(() => setMobileNavOpen(false))}
                </div>
              </SheetContent>
            </Sheet>

            {/* Command Palette Trigger */}
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="flex h-9 w-full max-w-xs items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-500 transition-colors hover:border-zinc-300 hover:bg-white hover:text-zinc-700 sm:w-72"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="size-3.5 shrink-0 text-zinc-400" />
                <span className="truncate">
                  Search orders, SKUs, customers...
                </span>
              </span>
              <kbd className="hidden shrink-0 rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-500 sm:inline-block">
                ⌘K
              </kbd>
            </button>
          </div>

          {/* Right Header Controls: Copilot + RBAC Switcher + Staff Badge + Storefront + Sign Out */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <AdminOpsCopilotDrawer />

            {/* RBAC Role Switcher (disabled in live API mode where backend JWT enforces RBAC) */}
            <Select
              value={activeRole}
              onValueChange={handleRoleSwitch}
              disabled={IS_API_MODE}
            >
              <SelectTrigger
                aria-label="Switch active RBAC role"
                title={
                  IS_API_MODE
                    ? "RBAC role enforced by backend JWT session"
                    : "Preview another staff RBAC role"
                }
                className="h-8 w-40 border-zinc-200 bg-white text-xs font-medium disabled:cursor-not-allowed disabled:opacity-75 sm:w-44"
              >
                <SelectValue>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={cn(
                        "inline-block size-2 rounded-full",
                        activeRole === "super_admin"
                          ? "bg-indigo-600"
                          : activeRole === "analyst"
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                      )}
                    />
                    <span className="truncate">{roleMeta.label}</span>
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent align="end">
                {STAFF_ROLE_LIST.map((item) => (
                  <SelectItem key={item.role} value={item.role}>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant="outline"
                        className={cn("px-1.5 py-0 text-[10px]", item.badgeClass)}
                      >
                        {item.label}
                      </Badge>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Staff Profile + MFA Verified Pill */}
            <div className="hidden items-center gap-2 border-l border-zinc-200 pl-3 xl:flex">
              <span className="text-xs font-medium text-zinc-800">
                {currentUser.fullName}
              </span>
              <Badge
                variant="outline"
                className="border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700"
              >
                <ShieldCheck className="size-3" />
                <span>MFA Verified</span>
              </Badge>
            </div>

            <Link
              href="/"
              className="hidden items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 md:inline-flex"
            >
              <span>Storefront</span>
              <ArrowUpRight className="size-3.5 text-zinc-400" />
            </Link>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleSignOut}
              className="h-8 px-2.5 text-xs text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            >
              <LogOut className="size-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </Button>
          </div>
        </header>

        {/* Workspace Canvas */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>

      {/* Global Command Palette */}
      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        activeRole={activeRole}
      />
    </div>
  );
}

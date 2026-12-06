"use client";

import { cn } from "cn";
import {
  ChevronDown,
  LayoutGrid,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  ShoppingBag,
  User,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAuth } from "@/context/auth-context";
import { useCart } from "@/context/cart-context";
import { formatMoney } from "@/lib/format";
import type { Category } from "@/types/commerce";
import { BrandLogo } from "./brand-logo";
import { SearchTypeahead } from "./search-typeahead";

const PRIMARY_NAV_LINKS = [
  { label: "Shop All", href: "/search" },
  { label: "Electronics", href: "/c/electronics" },
  { label: "Clothing", href: "/c/clothing" },
  { label: "Home & Kitchen", href: "/c/home-kitchen" },
  { label: "Track Order", href: "/track" },
  { label: "About", href: "/pages/about" },
] as const;

interface StorefrontNavbarProps {
  categories: Category[];
}

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "SM";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function StorefrontNavbar({ categories }: StorefrontNavbarProps) {
  const pathname = usePathname();
  const { currentUser, logout } = useAuth();
  const { itemCount, subtotalCents, setIsDrawerOpen } = useCart();
  const [categoriesOpen, setCategoriesOpen] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const dropdownRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setCategoriesOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setCategoriesOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-zinc-200 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Far Left: Mobile Trigger + Brand Logo */}
        <div className="flex items-center gap-2.5">
          <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
                aria-label="Open navigation menu"
              >
                <Menu className="size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-80 bg-white p-0 sm:max-w-sm">
              <SheetHeader className="border-b border-zinc-200 px-5 py-4 text-left">
                <SheetTitle className="flex items-center">
                  <BrandLogo />
                </SheetTitle>
                <SheetDescription className="sr-only">
                  Storefront navigation, categories, and portal links
                </SheetDescription>
              </SheetHeader>

              <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
                <Link
                  href="/search"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-600 transition-colors hover:border-zinc-300 hover:text-zinc-900"
                >
                  <Search className="size-4 text-zinc-500" />
                  <span>Search catalog...</span>
                </Link>

                <nav aria-label="Mobile primary navigation" className="space-y-1">
                  <p className="px-2 pb-1 text-xs font-medium tracking-wide text-zinc-500 uppercase">
                    Explore
                  </p>
                  {PRIMARY_NAV_LINKS.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={cn(
                        "flex items-center rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                        isActive(link.href)
                          ? "bg-indigo-50 text-indigo-600"
                          : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
                      )}
                    >
                      {link.label}
                    </Link>
                  ))}
                </nav>

                <Separator />

                <div className="space-y-1.5">
                  <p className="px-2 text-xs font-medium tracking-wide text-zinc-500 uppercase">
                    Categories
                  </p>
                  <div className="grid grid-cols-1 gap-0.5">
                    {categories.map((category) => (
                      <Link
                        key={category.id}
                        href={`/c/${category.slug}`}
                        onClick={() => setMobileMenuOpen(false)}
                        className={cn(
                          "flex items-center justify-between rounded-lg px-2.5 py-2 text-sm transition-colors",
                          isActive(`/c/${category.slug}`)
                            ? "bg-indigo-50 font-medium text-indigo-600"
                            : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
                        )}
                      >
                        <span>{category.name}</span>
                      </Link>
                    ))}
                  </div>
                </div>

                <Separator />

                <div className="space-y-1">
                  <p className="px-2 pb-1 text-xs font-medium tracking-wide text-zinc-500 uppercase">
                    Portals
                  </p>
                  {currentUser ? (
                    <>
                      <Link
                        href={
                          currentUser.userType === "staff"
                            ? "/admin"
                            : "/account"
                        }
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-indigo-600 transition-colors hover:bg-indigo-50"
                      >
                        <span className="flex size-6 items-center justify-center rounded-full bg-indigo-100 font-mono text-[11px] font-semibold text-indigo-700">
                          {getInitials(currentUser.fullName)}
                        </span>
                        <span className="truncate">
                          {currentUser.fullName} (
                          {currentUser.userType === "staff"
                            ? "Admin"
                            : "Account"}
                          )
                        </span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => {
                          void logout();
                          setMobileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
                      >
                        <LogOut className="size-4 text-zinc-500" />
                        <span>Sign Out</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <Link
                        href="/login"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
                      >
                        <User className="size-4 text-zinc-500" />
                        <span>Sign In / Account</span>
                      </Link>
                      <Link
                        href="/admin/login"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
                      >
                        <ShieldCheck className="size-4 text-zinc-500" />
                        <span>Staff Portal</span>
                      </Link>
                    </>
                  )}
                </div>
              </div>
            </SheetContent>
          </Sheet>

          <BrandLogo />
        </div>

        {/* Center (Desktop lg+): Categories Popover + Horizontal Links */}
        <nav
          aria-label="Primary storefront navigation"
          className="hidden lg:flex items-center gap-1"
        >
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setCategoriesOpen((prev) => !prev)}
              aria-expanded={categoriesOpen}
              aria-haspopup="true"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                categoriesOpen
                  ? "bg-zinc-100 text-zinc-900"
                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              )}
            >
              <LayoutGrid className="size-4 text-zinc-500" />
              <span>Categories</span>
              <ChevronDown
                className={cn(
                  "size-3.5 text-zinc-500 transition-transform duration-150",
                  categoriesOpen && "rotate-180"
                )}
              />
            </button>

            {categoriesOpen && (
              <div className="absolute top-full left-0 mt-2 w-80 rounded-lg border border-zinc-200 bg-white p-2 shadow-md">
                <div className="px-2.5 py-1.5 text-xs font-medium tracking-wide text-zinc-500 uppercase">
                  All Departments
                </div>
                <div className="grid grid-cols-1 gap-0.5">
                  {categories.map((category) => (
                    <Link
                      key={category.id}
                      href={`/c/${category.slug}`}
                      onClick={() => setCategoriesOpen(false)}
                      className={cn(
                        "flex items-center justify-between rounded-md px-2.5 py-2 text-sm transition-colors",
                        isActive(`/c/${category.slug}`)
                          ? "bg-indigo-50 font-medium text-indigo-600"
                          : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
                      )}
                    >
                      <span>{category.name}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>

          {PRIMARY_NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                isActive(link.href)
                  ? "bg-indigo-50 text-indigo-600"
                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              )}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        {/* Far Right: Search + Live Cart Total/Count + Account */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setSearchOpen(true)}
                aria-label="Search catalog"
                className="text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <Search className="size-4.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Search catalog</TooltipContent>
          </Tooltip>

          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            aria-label={`Open shopping bag with ${itemCount} items`}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-900 shadow-xs transition-all hover:border-zinc-300 hover:bg-zinc-50"
          >
            <span className="font-mono text-sm text-zinc-900">
              {formatMoney(subtotalCents)}
            </span>
            <span className="h-3.5 w-px bg-zinc-200" aria-hidden="true" />
            <span className="relative inline-flex items-center gap-1.5">
              <ShoppingBag className="size-4 text-indigo-600" />
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-indigo-600 px-1.5 py-0.5 font-mono text-[11px] leading-none font-semibold text-white">
                {itemCount}
              </span>
            </span>
          </button>

          <Tooltip>
            <TooltipTrigger asChild>
              {currentUser ? (
                <Link
                  href={currentUser.userType === "staff" ? "/admin" : "/account"}
                  aria-label={
                    currentUser.userType === "staff"
                      ? `${currentUser.fullName} — Admin Portal`
                      : `${currentUser.fullName} — Customer Account`
                  }
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                    currentUser.userType === "staff"
                      ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                      : "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                  )}
                >
                  <span className="font-mono">
                    {getInitials(currentUser.fullName)}
                  </span>
                </Link>
              ) : (
                <Button
                  variant="ghost"
                  size="icon"
                  asChild
                  className="text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                >
                  <Link href="/login" aria-label="Sign in or create account">
                    <User className="size-4.5" />
                  </Link>
                </Button>
              )}
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {currentUser
                ? currentUser.userType === "staff"
                  ? `${currentUser.fullName} · Admin Portal`
                  : `${currentUser.fullName} · Account`
                : "Sign in / Account"}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
      {/* Quick Search Dialog */}
      <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
        <DialogContent className="top-[22%] translate-y-0 overflow-visible bg-white p-5 sm:max-w-xl">
          <DialogHeader className="text-left">
            <DialogTitle className="text-base font-semibold text-zinc-900">
              Search ShopMate Catalog
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Find electronics, home goods, apparel, SKUs, or jump directly to a
              department.
            </DialogDescription>
          </DialogHeader>
          <SearchTypeahead
            autoFocus
            onNavigate={() => setSearchOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </header>
  );
}

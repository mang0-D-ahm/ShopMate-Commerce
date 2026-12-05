import Link from "next/link";
import { BrandLogo } from "./brand-logo";

const SHOP_LINKS = [
  { label: "Electronics", href: "/c/electronics" },
  { label: "Accessories", href: "/c/accessories" },
  { label: "Clothing", href: "/c/clothing" },
  { label: "Home & Kitchen", href: "/c/home-kitchen" },
  { label: "Sports & Outdoors", href: "/c/sports-outdoors" },
  { label: "Shop All", href: "/search" },
] as const;

const CARE_LINKS = [
  { label: "Track Order", href: "/track" },
  { label: "Shipping Policy", href: "/pages/shipping" },
  { label: "Returns & Refunds", href: "/pages/returns" },
  { label: "FAQ", href: "/faq" },
  { label: "About Us", href: "/pages/about" },
] as const;

const PORTAL_LEGAL_LINKS = [
  { label: "Customer Account", href: "/account" },
  { label: "Admin Portal", href: "/admin" },
  { label: "Privacy Policy", href: "/pages/privacy" },
  { label: "Terms of Service", href: "/pages/terms" },
] as const;

export function StorefrontFooter() {
  return (
    <footer className="border-t border-zinc-200 bg-white">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-4">
          {/* Brand Column */}
          <div className="space-y-4">
            <BrandLogo />
            <p className="max-w-xs text-sm leading-relaxed text-zinc-600">
              Thoughtfully engineered everyday goods, shipped fast from our US
              fulfillment hubs.
            </p>
            <div className="space-y-1 text-xs text-zinc-500">
              <p>US Support: Mon–Fri, 9:00 AM – 6:00 PM EST</p>
              <p className="font-mono text-zinc-600">
                support@shopmate.example
              </p>
            </div>
          </div>

          {/* Shop Column */}
          <div>
            <h3 className="text-xs font-semibold tracking-wider text-zinc-900 uppercase">
              Shop
            </h3>
            <ul className="mt-4 space-y-2.5">
              {SHOP_LINKS.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-sm text-zinc-600 transition-colors hover:text-indigo-600"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Customer Care Column */}
          <div>
            <h3 className="text-xs font-semibold tracking-wider text-zinc-900 uppercase">
              Customer Care
            </h3>
            <ul className="mt-4 space-y-2.5">
              {CARE_LINKS.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-sm text-zinc-600 transition-colors hover:text-indigo-600"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Portals & Legal Column */}
          <div>
            <h3 className="text-xs font-semibold tracking-wider text-zinc-900 uppercase">
              Portals &amp; Legal
            </h3>
            <ul className="mt-4 space-y-2.5">
              {PORTAL_LEGAL_LINKS.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-sm text-zinc-600 transition-colors hover:text-indigo-600"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-3 border-t border-zinc-200 pt-6 text-xs text-zinc-500 sm:flex-row sm:items-center">
          <p>&copy; 2026 ShopMate Commerce. All rights reserved.</p>
          <p className="font-mono text-zinc-500">
            Fulfilled from EWR-01 · DFW-02 · RNO-03
          </p>
        </div>
      </div>
    </footer>
  );
}

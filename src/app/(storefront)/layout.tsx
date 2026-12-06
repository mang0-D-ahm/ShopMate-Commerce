import * as React from "react";
import { AiAssistantWidget } from "@/components/storefront/ai-assistant-widget";
import { BrandLogo } from "@/components/storefront/brand-logo";
import { StorefrontFooter } from "@/components/storefront/footer";
import { StorefrontNavbar } from "@/components/storefront/navbar";
import { QuickCart } from "@/components/storefront/quick-cart";
import { mockApi } from "@/lib/api-mock";

function NavbarFallback() {
  return (
    <header className="sticky top-0 z-40 h-16 border-b border-zinc-200 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <BrandLogo />
      </div>
    </header>
  );
}

export default async function StorefrontLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const rootCategories = await mockApi.store.getCategories({ rootOnly: true });

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50">
      <React.Suspense fallback={<NavbarFallback />}>
        <StorefrontNavbar categories={rootCategories} />
      </React.Suspense>
      <main className="min-h-[calc(100vh-4rem)]">{children}</main>
      <StorefrontFooter />
      <AiAssistantWidget />
      <QuickCart />
    </div>
  );
}

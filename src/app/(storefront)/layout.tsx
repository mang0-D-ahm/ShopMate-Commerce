import { StorefrontFooter } from "@/components/storefront/footer";
import { StorefrontNavbar } from "@/components/storefront/navbar";
import { QuickCart } from "@/components/storefront/quick-cart";
import { mockApi } from "@/lib/api-mock";

export default async function StorefrontLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const rootCategories = await mockApi.store.getCategories({ rootOnly: true });

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50">
      <StorefrontNavbar categories={rootCategories} />
      <main className="min-h-[calc(100vh-4rem)]">{children}</main>
      <StorefrontFooter />
      <QuickCart />
    </div>
  );
}

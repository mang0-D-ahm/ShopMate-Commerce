import type { Metadata } from "next";
import { Inter, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AdminSystemProvider } from "@/context/admin-system-context";
import { AiProvider } from "@/context/ai-context";
import { AuthProvider } from "@/context/auth-context";
import { CartProvider } from "@/context/cart-context";
import { CatalogProvider } from "@/context/catalog-context";
import { ContentProvider } from "@/context/content-context";
import { InventoryProvider } from "@/context/inventory-context";
import { OrdersProvider } from "@/context/orders-context";
import { ReturnsProvider } from "@/context/returns-context";
import { TicketsProvider } from "@/context/tickets-context";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ShopMate Commerce",
  description:
    "Modern e-commerce storefront, order fulfillment, and operations platform.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background font-sans text-foreground">
        <AuthProvider>
          <AdminSystemProvider>
            <CatalogProvider>
              <InventoryProvider>
                <OrdersProvider>
                  <ReturnsProvider>
                    <TicketsProvider>
                      <ContentProvider>
                        <AiProvider>
                          <CartProvider>
                            <TooltipProvider>
                              {children}
                              <Toaster theme="light" position="bottom-right" />
                            </TooltipProvider>
                          </CartProvider>
                        </AiProvider>
                      </ContentProvider>
                    </TicketsProvider>
                  </ReturnsProvider>
                </OrdersProvider>
              </InventoryProvider>
            </CatalogProvider>
          </AdminSystemProvider>
        </AuthProvider>
      </body>
    </html>
  );
}

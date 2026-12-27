import type { Metadata } from "next";
import { Inter, Geist_Mono } from "next/font/google";
import Script from "next/script";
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
import { getSiteUrl } from "@/lib/site-url";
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
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: "ShopMate Commerce — Modern Curated Retail",
    template: "%s | ShopMate Commerce",
  },
  description:
    "Curated everyday goods storefront with real-time US multi-hub fulfillment, customer portal, operations admin console, and tool-grounded AI concierge.",
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: "ShopMate Commerce",
    title: "ShopMate Commerce — Modern Curated Retail",
    description:
      "Modern curated retail storefront, US multi-hub fulfillment operations console, and tool-grounded AI shopping assistant.",
  },
  twitter: {
    card: "summary_large_image",
    title: "ShopMate Commerce — Modern Curated Retail",
    description:
      "Modern curated retail storefront, US multi-hub fulfillment operations console, and tool-grounded AI shopping assistant.",
  },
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
                              <Script
                                src="https://chattermate.ai/widget/v1/loader.js"
                                data-agent="agt_c65285df46e9779820f3f889"
                                strategy="afterInteractive"
                              />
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

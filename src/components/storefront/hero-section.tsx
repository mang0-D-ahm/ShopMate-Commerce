import { ArrowRight, PackageCheck, Star } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/format";
import type { Product } from "@/types/commerce";

interface HeroSectionProps {
  featuredProduct: Product;
  secondaryProducts: Product[];
}

function getPrimaryImage(product: Product) {
  return (
    product.images.find((image) => image.isPrimary) ?? product.images[0] ?? null
  );
}

function getDefaultVariant(product: Product) {
  return (
    product.variants.find((variant) => variant.isDefault) ??
    product.variants[0] ??
    null
  );
}

export function HeroSection({
  featuredProduct,
  secondaryProducts,
}: HeroSectionProps) {
  const heroImage = getPrimaryImage(featuredProduct);
  const heroVariant = getDefaultVariant(featuredProduct);
  const secondaryPair = secondaryProducts.slice(0, 2);

  return (
    <section className="relative overflow-hidden bg-zinc-50 py-12 sm:py-16 lg:py-24">
      {/* Faint low-opacity radial indigo tint & abstract geometric SVG rings */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,_rgba(79,70,229,0.08),_transparent_58%)]"
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 800 800"
        fill="none"
        className="pointer-events-none absolute -top-36 -right-32 size-[640px] text-indigo-600/[0.055]"
      >
        <circle cx="400" cy="400" r="160" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="400" cy="400" r="245" stroke="currentColor" strokeWidth="1.25" strokeDasharray="6 10" />
        <circle cx="400" cy="400" r="335" stroke="currentColor" strokeWidth="1" />
        <path d="M90 400h620M400 90v620" stroke="currentColor" strokeWidth="0.75" opacity="0.5" />
      </svg>

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-14">
          {/* Left Column (lg:col-span-7) — Featured Product Showcase */}
          <div className="lg:col-span-7">
            <div className="rounded-2xl border border-zinc-200/80 bg-white/85 p-3 shadow-sm backdrop-blur-sm">
              <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-zinc-100">
                {heroImage ? (
                  <Image
                    src={heroImage.url}
                    alt={heroImage.alt || featuredProduct.name}
                    fill
                    priority
                    sizes="(max-width: 1024px) 100vw, 58vw"
                    className="object-cover"
                  />
                ) : null}

                {/* Subtle Floating Product Highlight Pill Card */}
                <Link
                  href={`/p/${featuredProduct.slug}`}
                  className="group absolute right-3 bottom-3 left-3 flex items-center justify-between gap-4 rounded-xl border border-zinc-200/90 bg-white/95 p-3.5 shadow-md backdrop-blur-md transition-all hover:border-indigo-200 hover:shadow-lg sm:left-auto sm:min-w-80"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-indigo-600">
                      <span>Featured Pick</span>
                      <span className="text-zinc-300">·</span>
                      <span className="inline-flex items-center gap-1 text-zinc-700">
                        <Star className="size-3 fill-amber-400 text-amber-400" />
                        {featuredProduct.ratingAvg.toFixed(1)}
                      </span>
                    </div>
                    <p className="truncate text-sm font-semibold text-zinc-900 group-hover:text-indigo-600">
                      {featuredProduct.name}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-zinc-900">
                      {formatMoney(heroVariant?.priceCents ?? 0)}
                    </span>
                    <span className="flex size-7 items-center justify-center rounded-full bg-zinc-100 text-zinc-700 transition-colors group-hover:bg-indigo-600 group-hover:text-white">
                      <ArrowRight className="size-3.5" />
                    </span>
                  </div>
                </Link>
              </div>

              {/* Two Small Secondary Preview Thumbnails */}
              {secondaryPair.length > 0 ? (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {secondaryPair.map((item) => {
                    const thumb = getPrimaryImage(item);
                    const variant = getDefaultVariant(item);
                    return (
                      <Link
                        key={item.id}
                        href={`/p/${item.slug}`}
                        className="group flex items-center gap-3 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 transition-all hover:border-zinc-300 hover:bg-white hover:shadow-xs"
                      >
                        <div className="relative size-14 shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100">
                          {thumb ? (
                            <Image
                              src={thumb.url}
                              alt={thumb.alt || item.name}
                              fill
                              sizes="56px"
                              className="object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-zinc-900 group-hover:text-indigo-600">
                            {item.name}
                          </p>
                          <div className="mt-1 flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-medium text-zinc-700">
                              {formatMoney(variant?.priceCents ?? 0)}
                            </span>
                            <span className="text-[11px] text-zinc-500">
                              View item →
                            </span>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>

          {/* Right Column (lg:col-span-5) — Editorial Copy & Primary CTA */}
          <div className="space-y-6 lg:col-span-5">
            <p className="text-xs font-semibold tracking-wide text-indigo-600 uppercase">
              Curated Retail · Multi-Warehouse Fulfillment
            </p>

            <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-zinc-900 sm:text-5xl">
              Everyday objects, built for lasting utility.
            </h1>

            <p className="text-base leading-relaxed text-zinc-600">
              Shop precision electronics, tactile home goods, tailored apparel,
              and everyday carry essentials vetted for durability. Every order
              ships fast from our Newark, Dallas, and Reno fulfillment hubs with
              live tracking.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                asChild
                size="lg"
                className="h-11 bg-indigo-600 px-6 text-sm font-medium text-white shadow-xs hover:bg-indigo-700"
              >
                <Link href="/search">
                  <span>Shop Collection</span>
                  <ArrowRight className="size-4" />
                </Link>
              </Button>

              <Button
                asChild
                variant="outline"
                size="lg"
                className="h-11 border-zinc-200 bg-white px-5 text-sm font-medium text-zinc-900 hover:bg-zinc-100"
              >
                <Link href="/track">
                  <PackageCheck className="size-4 text-indigo-600" />
                  <span>Track an Order</span>
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

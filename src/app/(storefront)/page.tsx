import { FeaturedCategories } from "@/components/storefront/featured-categories";
import { HeroSection } from "@/components/storefront/hero-section";
import { ProductGridSection } from "@/components/storefront/product-grid-section";
import { TrustStrip } from "@/components/storefront/trust-strip";
import { mockApi } from "@/lib/api-mock";
import type { Product } from "@/types/commerce";

function buildBalancedRow(
  primary: Product[],
  fallbackPool: Product[],
  targetCount = 4
): Product[] {
  const seen = new Set(primary.map((item) => item.id));
  const result = [...primary];

  for (const candidate of fallbackPool) {
    if (result.length >= targetCount) break;
    if (!seen.has(candidate.id)) {
      seen.add(candidate.id);
      result.push(candidate);
    }
  }

  return result.slice(0, targetCount);
}

export default async function HomePage() {
  const [categories, brands, allProducts, bestSellerPool, newArrivalPool] =
    await Promise.all([
      mockApi.store.getCategories(),
      mockApi.store.getBrands(),
      mockApi.store.getProducts({ sort: "featured" }),
      mockApi.store.getProducts({ bestSellerOnly: true, sort: "rating" }),
      mockApi.store.getProducts({ newArrivalOnly: true, sort: "newest" }),
    ]);

  const brandNamesById = Object.fromEntries(
    brands.map((brand) => [brand.id, brand.name])
  );
  const categoryNamesById = Object.fromEntries(
    categories.map((category) => [category.id, category.name])
  );

  const rootCategories = categories
    .filter((category) => category.parentId === null)
    .slice(0, 8)
    .map((root) => ({
      ...root,
      subcategoryCount: categories.filter((c) => c.parentId === root.id).length,
    }));

  const featuredProduct =
    allProducts.find((product) => product.slug === "kova-studio-anc-headphones") ??
    allProducts.find((product) => product.isFeatured) ??
    allProducts[0];

  const secondaryProducts = allProducts
    .filter(
      (product) =>
        product.id !== featuredProduct.id &&
        (product.slug === "hearthstone-stagg-pour-over-kettle" ||
          product.slug === "northline-transit-22l-backpack")
    )
    .slice(0, 2);

  const resolvedSecondary =
    secondaryProducts.length >= 2
      ? secondaryProducts
      : allProducts
          .filter((product) => product.id !== featuredProduct.id)
          .slice(0, 2);

  const bestSellers = buildBalancedRow(bestSellerPool, allProducts, 4);
  const newArrivals = buildBalancedRow(newArrivalPool, allProducts, 4);

  return (
    <>
      <HeroSection
        featuredProduct={featuredProduct}
        secondaryProducts={resolvedSecondary}
      />

      <TrustStrip />

      <FeaturedCategories categories={rootCategories} />

      <ProductGridSection
        eyebrow="Customer Favorites"
        title="Best Sellers"
        subtitle="Top-rated everyday essentials with verified stock across our US hubs."
        viewAllHref="/search?sort=best_selling"
        products={bestSellers}
        brandNamesById={brandNamesById}
        categoryNamesById={categoryNamesById}
        surface="white"
      />

      <ProductGridSection
        eyebrow="Just Landed"
        title="New Arrivals"
        subtitle="Fresh releases in studio audio, kitchen gear, merino knitwear, and workspace tools."
        viewAllHref="/search?sort=newest"
        products={newArrivals}
        brandNamesById={brandNamesById}
        categoryNamesById={categoryNamesById}
        surface="zinc"
      />
    </>
  );
}

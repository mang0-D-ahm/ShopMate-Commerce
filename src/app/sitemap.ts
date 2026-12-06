import type { MetadataRoute } from "next";
import { CATEGORIES, CMS_PAGES, PRODUCTS } from "@/data/mock-db";
import { getSiteUrl } from "@/lib/site-url";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getSiteUrl();
  const staticLastMod = new Date("2026-11-26T00:00:00Z");

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}/`,
      lastModified: staticLastMod,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: `${baseUrl}/search`,
      lastModified: staticLastMod,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/faq`,
      lastModified: staticLastMod,
      changeFrequency: "weekly",
      priority: 0.7,
    },
    {
      url: `${baseUrl}/track`,
      lastModified: staticLastMod,
      changeFrequency: "weekly",
      priority: 0.6,
    },
  ];

  const cmsRoutes: MetadataRoute.Sitemap = CMS_PAGES.filter(
    (page) => page.isPublished
  ).map((page) => ({
    url: `${baseUrl}/pages/${page.slug}`,
    lastModified: new Date(page.updatedAt),
    changeFrequency: "monthly",
    priority: 0.6,
  }));

  const categoryRoutes: MetadataRoute.Sitemap = CATEGORIES.map((cat) => ({
    url: `${baseUrl}/c/${cat.slug}`,
    lastModified: staticLastMod,
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  const productRoutes: MetadataRoute.Sitemap = PRODUCTS.filter(
    (product) => product.status === "active"
  ).map((product) => ({
    url: `${baseUrl}/p/${product.slug}`,
    lastModified: new Date(product.updatedAt),
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  return [...staticRoutes, ...cmsRoutes, ...categoryRoutes, ...productRoutes];
}

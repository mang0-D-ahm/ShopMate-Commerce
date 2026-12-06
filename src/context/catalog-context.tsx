"use client";

import * as React from "react";
import { BRANDS, CATEGORIES, PRODUCTS } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import type {
  Brand,
  Category,
  Product,
  ProductImage,
  ProductStatus,
  ProductVariant,
} from "@/types/commerce";

const CATALOG_STORAGE_KEY = "shopmate_catalog_v1";

interface StoredCatalogState {
  products: Product[];
  categories: Category[];
  brands: Brand[];
  customTags: string[];
}

const SEEDED_CATALOG_STATE: StoredCatalogState = {
  products: [...PRODUCTS],
  categories: [...CATEGORIES],
  brands: [...BRANDS],
  customTags: [],
};

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedState: StoredCatalogState = SEEDED_CATALOG_STATE;

function emitCatalogChange() {
  for (const listener of listeners) {
    listener();
  }
}

function readCatalogSnapshot(): StoredCatalogState {
  if (typeof window === "undefined") {
    return SEEDED_CATALOG_STATE;
  }
  try {
    const raw = window.localStorage.getItem(CATALOG_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedState;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedState = SEEDED_CATALOG_STATE;
      return cachedState;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      cachedRaw = raw;
      cachedState = SEEDED_CATALOG_STATE;
      return cachedState;
    }
    const obj = parsed as Partial<StoredCatalogState>;
    const nextState: StoredCatalogState = {
      products: Array.isArray(obj.products)
        ? obj.products
        : SEEDED_CATALOG_STATE.products,
      categories: Array.isArray(obj.categories)
        ? obj.categories
        : SEEDED_CATALOG_STATE.categories,
      brands: Array.isArray(obj.brands)
        ? obj.brands
        : SEEDED_CATALOG_STATE.brands,
      customTags: Array.isArray(obj.customTags)
        ? obj.customTags.filter((t): t is string => typeof t === "string")
        : [],
    };
    cachedRaw = raw;
    cachedState = nextState;
    return cachedState;
  } catch {
    cachedRaw = null;
    cachedState = SEEDED_CATALOG_STATE;
    return SEEDED_CATALOG_STATE;
  }
}

function writeCatalogSnapshot(nextState: StoredCatalogState) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const serialized = JSON.stringify(nextState);
    cachedRaw = serialized;
    cachedState = nextState;
    window.localStorage.setItem(CATALOG_STORAGE_KEY, serialized);
    emitCatalogChange();
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function subscribeToCatalog(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CATALOG_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerCatalogSnapshot(): StoredCatalogState {
  return SEEDED_CATALOG_STATE;
}

export function slugifyValue(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase().replace(/\s+/g, "-");
}

function normalizeVariants(
  productId: string,
  variants: Omit<ProductVariant, "productId">[]
): ProductVariant[] {
  const mapped: ProductVariant[] = variants.map((v, idx) => ({
    ...v,
    id: v.id || `var-${productId}-${idx + 1}-${Date.now()}`,
    productId,
    sku: v.sku.trim().toUpperCase(),
    title: v.title.trim(),
    priceCents: Math.max(0, Math.round(v.priceCents)),
    compareAtCents:
      typeof v.compareAtCents === "number" && v.compareAtCents > 0
        ? Math.round(v.compareAtCents)
        : undefined,
    weightGrams: Math.max(0, Math.round(v.weightGrams || 0)),
    options: v.options ?? {},
    isDefault: Boolean(v.isDefault),
  }));

  if (mapped.length > 0) {
    const firstDefaultIdx = mapped.findIndex((v) => v.isDefault);
    const activeDefaultIdx = firstDefaultIdx >= 0 ? firstDefaultIdx : 0;
    return mapped.map((v, idx) => ({
      ...v,
      isDefault: idx === activeDefaultIdx,
    }));
  }
  return mapped;
}

function normalizeImages(images: ProductImage[]): ProductImage[] {
  const cleaned = images
    .filter((img) => img.url.trim().length > 0)
    .map((img, idx) => ({
      ...img,
      id: img.id || `img-${Date.now()}-${idx}`,
      url: img.url.trim(),
      alt: img.alt.trim(),
      sortOrder: idx + 1,
      isPrimary: Boolean(img.isPrimary),
    }));

  if (cleaned.length > 0) {
    const firstPrimaryIdx = cleaned.findIndex((img) => img.isPrimary);
    const activeIdx = firstPrimaryIdx >= 0 ? firstPrimaryIdx : 0;
    return cleaned.map((img, idx) => ({
      ...img,
      isPrimary: idx === activeIdx,
    }));
  }
  return cleaned;
}

export interface ProductInput {
  name: string;
  slug: string;
  categoryId: string;
  brandId: string;
  shortDesc: string;
  description: string;
  specs: Record<string, string>;
  status: ProductStatus;
  tags: string[];
  images: ProductImage[];
  variants: Omit<ProductVariant, "productId">[];
  isFeatured?: boolean;
  isBestSeller?: boolean;
  isNewArrival?: boolean;
}

export interface BulkImportProductRow {
  name: string;
  sku: string;
  categorySlug: string;
  brandSlug: string;
  priceUsd: number;
  status: ProductStatus;
  shortDesc?: string;
}

export interface BulkImportResult {
  createdCount: number;
  skippedCount: number;
  errors: string[];
}

export interface CategoryInput {
  name: string;
  slug: string;
  parentId: string | null;
  description: string;
  imageUrl: string;
}

export interface BrandInput {
  name: string;
  slug: string;
  description?: string;
  websiteUrl?: string;
  logoUrl?: string;
}

export type CatalogResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export type CatalogActionResult =
  | { ok: true }
  | { ok: false; error: string };

export interface CatalogContextValue {
  products: Product[];
  categories: Category[];
  brands: Brand[];
  allTags: string[];
  createProduct: (input: ProductInput) => CatalogResult<Product>;
  updateProduct: (id: string, input: ProductInput) => CatalogResult<Product>;
  duplicateProduct: (id: string) => CatalogResult<Product>;
  setProductStatus: (
    id: string,
    status: ProductStatus
  ) => CatalogResult<Product>;
  bulkImportProducts: (rows: BulkImportProductRow[]) => BulkImportResult;
  createCategory: (input: CategoryInput) => CatalogResult<Category>;
  updateCategory: (id: string, input: CategoryInput) => CatalogResult<Category>;
  deleteCategory: (id: string) => CatalogActionResult;
  createBrand: (input: BrandInput) => CatalogResult<Brand>;
  updateBrand: (id: string, input: BrandInput) => CatalogResult<Brand>;
  deleteBrand: (id: string) => CatalogActionResult;
  addTag: (tagName: string) => CatalogActionResult;
  renameTag: (oldTag: string, newTag: string) => CatalogActionResult;
  deleteTag: (tagName: string) => CatalogActionResult;
}

const CatalogContext = React.createContext<CatalogContextValue | null>(null);

function computeAllTags(products: Product[], customTags: string[]): string[] {
  const tagSet = new Set<string>();
  for (const product of products) {
    for (const tag of product.tags) {
      const normalized = normalizeTag(tag);
      if (normalized) tagSet.add(normalized);
    }
  }
  for (const tag of customTags) {
    const normalized = normalizeTag(tag);
    if (normalized) tagSet.add(normalized);
  }
  return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
}

export function CatalogProvider({ children }: { children: React.ReactNode }) {
  const storedState = React.useSyncExternalStore(
    subscribeToCatalog,
    readCatalogSnapshot,
    getServerCatalogSnapshot
  );

  const allTags = React.useMemo(
    () => computeAllTags(storedState.products, storedState.customTags),
    [storedState.products, storedState.customTags]
  );

  const createProduct = React.useCallback(
    (input: ProductInput): CatalogResult<Product> => {
      const current = readCatalogSnapshot();
      const name = input.name.trim();
      const slug = slugifyValue(input.slug || name);
      if (!name) {
        return { ok: false, error: "Product name is required." };
      }
      if (!slug) {
        return { ok: false, error: "Product slug is required." };
      }
      if (
        current.products.some(
          (p) => p.slug.toLowerCase() === slug.toLowerCase()
        )
      ) {
        return {
          ok: false,
          error: `Slug "${slug}" is already used by another product.`,
        };
      }
      if (input.variants.length === 0) {
        return { ok: false, error: "Add at least one variant with a SKU." };
      }

      const existingSkus = new Set(
        current.products.flatMap((p) =>
          p.variants.map((v) => v.sku.trim().toUpperCase())
        )
      );
      const localSkus = new Set<string>();
      for (const variant of input.variants) {
        const sku = variant.sku.trim().toUpperCase();
        if (!sku) {
          return { ok: false, error: "Every variant must have a SKU." };
        }
        if (existingSkus.has(sku) || localSkus.has(sku)) {
          return {
            ok: false,
            error: `Duplicate SKU "${sku}". SKUs must be unique across the catalog.`,
          };
        }
        localSkus.add(sku);
      }

      const nowIso = new Date().toISOString();
      const productId = `prod-${slug}-${Date.now().toString(36)}`;
      const newProduct: Product = {
        id: productId,
        categoryId: input.categoryId,
        brandId: input.brandId,
        slug,
        name,
        shortDesc: input.shortDesc.trim(),
        description: input.description.trim(),
        specs: input.specs,
        status: input.status,
        ratingAvg: 0,
        ratingCount: 0,
        tags: Array.from(
          new Set(input.tags.map(normalizeTag).filter(Boolean))
        ),
        images: normalizeImages(input.images),
        variants: normalizeVariants(productId, input.variants),
        isFeatured: Boolean(input.isFeatured),
        isBestSeller: Boolean(input.isBestSeller),
        isNewArrival: Boolean(input.isNewArrival),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      writeCatalogSnapshot({
        ...current,
        products: [newProduct, ...current.products],
      });

      return { ok: true, data: newProduct };
    },
    []
  );

  const updateProduct = React.useCallback(
    (id: string, input: ProductInput): CatalogResult<Product> => {
      const current = readCatalogSnapshot();
      const existing = current.products.find((p) => p.id === id);
      if (!existing) {
        return { ok: false, error: "Product not found." };
      }

      const name = input.name.trim();
      const slug = slugifyValue(input.slug || name);
      if (!name) {
        return { ok: false, error: "Product name is required." };
      }
      if (!slug) {
        return { ok: false, error: "Product slug is required." };
      }
      if (
        current.products.some(
          (p) => p.id !== id && p.slug.toLowerCase() === slug.toLowerCase()
        )
      ) {
        return {
          ok: false,
          error: `Slug "${slug}" is already used by another product.`,
        };
      }
      if (input.variants.length === 0) {
        return { ok: false, error: "At least one variant is required." };
      }

      const otherSkus = new Set(
        current.products
          .filter((p) => p.id !== id)
          .flatMap((p) => p.variants.map((v) => v.sku.trim().toUpperCase()))
      );
      const localSkus = new Set<string>();
      for (const variant of input.variants) {
        const sku = variant.sku.trim().toUpperCase();
        if (!sku) {
          return { ok: false, error: "Every variant must have a SKU." };
        }
        if (otherSkus.has(sku) || localSkus.has(sku)) {
          return {
            ok: false,
            error: `Duplicate SKU "${sku}". SKUs must be unique across the catalog.`,
          };
        }
        localSkus.add(sku);
      }

      const updated: Product = {
        ...existing,
        categoryId: input.categoryId,
        brandId: input.brandId,
        slug,
        name,
        shortDesc: input.shortDesc.trim(),
        description: input.description.trim(),
        specs: input.specs,
        status: input.status,
        tags: Array.from(
          new Set(input.tags.map(normalizeTag).filter(Boolean))
        ),
        images: normalizeImages(input.images),
        variants: normalizeVariants(existing.id, input.variants),
        isFeatured: Boolean(input.isFeatured),
        isBestSeller: Boolean(input.isBestSeller),
        isNewArrival: Boolean(input.isNewArrival),
        updatedAt: new Date().toISOString(),
      };

      writeCatalogSnapshot({
        ...current,
        products: current.products.map((p) => (p.id === id ? updated : p)),
      });

      return { ok: true, data: updated };
    },
    []
  );

  const duplicateProduct = React.useCallback(
    (id: string): CatalogResult<Product> => {
      const current = readCatalogSnapshot();
      const source = current.products.find((p) => p.id === id);
      if (!source) {
        return { ok: false, error: "Product not found." };
      }

      const existingSlugs = new Set(
        current.products.map((p) => p.slug.toLowerCase())
      );
      let copySlug = `${source.slug}-copy`;
      let counter = 2;
      while (existingSlugs.has(copySlug)) {
        copySlug = `${source.slug}-copy-${counter}`;
        counter += 1;
      }

      const existingSkus = new Set(
        current.products.flatMap((p) =>
          p.variants.map((v) => v.sku.toUpperCase())
        )
      );

      const nowIso = new Date().toISOString();
      const newId = `prod-${copySlug}-${Date.now().toString(36)}`;

      const clonedVariants: ProductVariant[] = source.variants.map((v, idx) => {
        let candidateSku = `${v.sku}-COPY`;
        let skuSeq = 2;
        while (existingSkus.has(candidateSku.toUpperCase())) {
          candidateSku = `${v.sku}-COPY${skuSeq}`;
          skuSeq += 1;
        }
        existingSkus.add(candidateSku.toUpperCase());
        return {
          ...v,
          id: `var-${newId}-${idx + 1}`,
          productId: newId,
          sku: candidateSku,
        };
      });

      const duplicated: Product = {
        ...source,
        id: newId,
        name: `${source.name} (Copy)`,
        slug: copySlug,
        status: "draft",
        ratingAvg: 0,
        ratingCount: 0,
        variants: clonedVariants,
        images: source.images.map((img, idx) => ({
          ...img,
          id: `img-${newId}-${idx + 1}`,
        })),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      writeCatalogSnapshot({
        ...current,
        products: [duplicated, ...current.products],
      });

      return { ok: true, data: duplicated };
    },
    []
  );

  const setProductStatus = React.useCallback(
    (id: string, status: ProductStatus): CatalogResult<Product> => {
      const current = readCatalogSnapshot();
      const target = current.products.find((p) => p.id === id);
      if (!target) {
        return { ok: false, error: "Product not found." };
      }
      const updated: Product = {
        ...target,
        status,
        updatedAt: new Date().toISOString(),
      };
      writeCatalogSnapshot({
        ...current,
        products: current.products.map((p) => (p.id === id ? updated : p)),
      });
      return { ok: true, data: updated };
    },
    []
  );

  const bulkImportProducts = React.useCallback(
    (rows: BulkImportProductRow[]): BulkImportResult => {
      const current = readCatalogSnapshot();
      const categoryBySlug = new Map(
        current.categories.map((c) => [c.slug.toLowerCase(), c])
      );
      const brandBySlug = new Map(
        current.brands.map((b) => [b.slug.toLowerCase(), b])
      );
      const usedSkus = new Set(
        current.products.flatMap((p) =>
          p.variants.map((v) => v.sku.toUpperCase())
        )
      );
      const usedSlugs = new Set(
        current.products.map((p) => p.slug.toLowerCase())
      );

      const created: Product[] = [];
      const errors: string[] = [];
      let skippedCount = 0;
      const nowIso = new Date().toISOString();

      rows.forEach((row, index) => {
        const cleanSku = row.sku.trim().toUpperCase();
        const cat = categoryBySlug.get(row.categorySlug.trim().toLowerCase());
        const brand = brandBySlug.get(row.brandSlug.trim().toLowerCase());
        const priceCents = Math.round(row.priceUsd * 100);

        if (!row.name.trim() || !cleanSku || !cat || !brand || priceCents <= 0) {
          skippedCount += 1;
          errors.push(`Row ${index + 1}: Missing or invalid required fields.`);
          return;
        }
        if (usedSkus.has(cleanSku)) {
          skippedCount += 1;
          errors.push(`Row ${index + 1}: SKU ${cleanSku} already exists.`);
          return;
        }

        const baseSlug = slugifyValue(row.name);
        let finalSlug = baseSlug || `imported-${Date.now()}-${index}`;
        let suffix = 2;
        while (usedSlugs.has(finalSlug)) {
          finalSlug = `${baseSlug}-${suffix}`;
          suffix += 1;
        }

        usedSkus.add(cleanSku);
        usedSlugs.add(finalSlug);

        const productId = `prod-csv-${Date.now().toString(36)}-${index}`;
        created.push({
          id: productId,
          categoryId: cat.id,
          brandId: brand.id,
          slug: finalSlug,
          name: row.name.trim(),
          shortDesc:
            row.shortDesc?.trim() ||
            `Imported ${brand.name} product in ${cat.name}.`,
          description:
            row.shortDesc?.trim() ||
            `Imported via bulk catalog CSV for ${brand.name} (${cat.name}).`,
          specs: { SKU: cleanSku, Brand: brand.name },
          status: row.status,
          ratingAvg: 0,
          ratingCount: 0,
          tags: [cat.slug],
          images: [
            {
              id: `img-${productId}-1`,
              url: cat.imageUrl,
              alt: row.name.trim(),
              sortOrder: 1,
              isPrimary: true,
            },
          ],
          variants: [
            {
              id: `var-${productId}-1`,
              productId,
              sku: cleanSku,
              title: "Default",
              priceCents,
              weightGrams: 500,
              options: { Edition: "Standard" },
              isDefault: true,
            },
          ],
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      });

      if (created.length > 0) {
        writeCatalogSnapshot({
          ...current,
          products: [...created, ...current.products],
        });
      }

      return {
        createdCount: created.length,
        skippedCount,
        errors,
      };
    },
    []
  );

  const createCategory = React.useCallback(
    (input: CategoryInput): CatalogResult<Category> => {
      const current = readCatalogSnapshot();
      const name = input.name.trim();
      const slug = slugifyValue(input.slug || name);
      if (!name || !slug) {
        return { ok: false, error: "Category name and slug are required." };
      }
      if (
        current.categories.some(
          (c) => c.slug.toLowerCase() === slug.toLowerCase()
        )
      ) {
        return {
          ok: false,
          error: `Category slug "${slug}" already exists.`,
        };
      }

      const nextCat: Category = {
        id: `cat-${slug}-${Date.now().toString(36)}`,
        parentId: input.parentId || null,
        slug,
        name,
        description: input.description.trim(),
        imageUrl:
          input.imageUrl.trim() ||
          "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80",
        sortOrder:
          current.categories.filter((c) => c.parentId === input.parentId)
            .length + 1,
      };

      writeCatalogSnapshot({
        ...current,
        categories: [...current.categories, nextCat],
      });

      return { ok: true, data: nextCat };
    },
    []
  );

  const updateCategory = React.useCallback(
    (id: string, input: CategoryInput): CatalogResult<Category> => {
      const current = readCatalogSnapshot();
      const target = current.categories.find((c) => c.id === id);
      if (!target) {
        return { ok: false, error: "Category not found." };
      }
      const name = input.name.trim();
      const slug = slugifyValue(input.slug || name);
      if (!name || !slug) {
        return { ok: false, error: "Category name and slug are required." };
      }
      if (input.parentId === id) {
        return { ok: false, error: "A category cannot be its own parent." };
      }
      if (
        current.categories.some(
          (c) => c.id !== id && c.slug.toLowerCase() === slug.toLowerCase()
        )
      ) {
        return {
          ok: false,
          error: `Category slug "${slug}" is already used.`,
        };
      }

      const updated: Category = {
        ...target,
        name,
        slug,
        parentId: input.parentId || null,
        description: input.description.trim(),
        imageUrl: input.imageUrl.trim() || target.imageUrl,
      };

      writeCatalogSnapshot({
        ...current,
        categories: current.categories.map((c) => (c.id === id ? updated : c)),
      });

      return { ok: true, data: updated };
    },
    []
  );

  const deleteCategory = React.useCallback(
    (id: string): CatalogActionResult => {
      const current = readCatalogSnapshot();
      const hasChildren = current.categories.some((c) => c.parentId === id);
      if (hasChildren) {
        return {
          ok: false,
          error:
            "Cannot delete a category that still has child subcategories. Delete or reassign subcategories first.",
        };
      }
      const assignedCount = current.products.filter(
        (p) => p.categoryId === id
      ).length;
      if (assignedCount > 0) {
        return {
          ok: false,
          error: `Cannot delete category: ${assignedCount} ${assignedCount === 1 ? "product is" : "products are"} assigned to it.`,
        };
      }
      writeCatalogSnapshot({
        ...current,
        categories: current.categories.filter((c) => c.id !== id),
      });
      return { ok: true };
    },
    []
  );

  const createBrand = React.useCallback(
    (input: BrandInput): CatalogResult<Brand> => {
      const current = readCatalogSnapshot();
      const name = input.name.trim();
      const slug = slugifyValue(input.slug || name);
      if (!name || !slug) {
        return { ok: false, error: "Brand name and slug are required." };
      }
      if (
        current.brands.some((b) => b.slug.toLowerCase() === slug.toLowerCase())
      ) {
        return { ok: false, error: `Brand slug "${slug}" already exists.` };
      }

      const nextBrand: Brand = {
        id: `brand-${slug}-${Date.now().toString(36)}`,
        slug,
        name,
        description: input.description?.trim() || undefined,
        websiteUrl: input.websiteUrl?.trim() || undefined,
        logoUrl: input.logoUrl?.trim() || undefined,
      };

      writeCatalogSnapshot({
        ...current,
        brands: [...current.brands, nextBrand],
      });

      return { ok: true, data: nextBrand };
    },
    []
  );

  const updateBrand = React.useCallback(
    (id: string, input: BrandInput): CatalogResult<Brand> => {
      const current = readCatalogSnapshot();
      const target = current.brands.find((b) => b.id === id);
      if (!target) {
        return { ok: false, error: "Brand not found." };
      }
      const name = input.name.trim();
      const slug = slugifyValue(input.slug || name);
      if (!name || !slug) {
        return { ok: false, error: "Brand name and slug are required." };
      }
      if (
        current.brands.some(
          (b) => b.id !== id && b.slug.toLowerCase() === slug.toLowerCase()
        )
      ) {
        return { ok: false, error: `Brand slug "${slug}" is already used.` };
      }

      const updated: Brand = {
        ...target,
        name,
        slug,
        description: input.description?.trim() || undefined,
        websiteUrl: input.websiteUrl?.trim() || undefined,
        logoUrl: input.logoUrl?.trim() || undefined,
      };

      writeCatalogSnapshot({
        ...current,
        brands: current.brands.map((b) => (b.id === id ? updated : b)),
      });

      return { ok: true, data: updated };
    },
    []
  );

  const deleteBrand = React.useCallback((id: string): CatalogActionResult => {
    const current = readCatalogSnapshot();
    const assignedCount = current.products.filter(
      (p) => p.brandId === id
    ).length;
    if (assignedCount > 0) {
      return {
        ok: false,
        error: `Cannot delete brand: ${assignedCount} ${assignedCount === 1 ? "product is" : "products are"} assigned to it.`,
      };
    }
    writeCatalogSnapshot({
      ...current,
      brands: current.brands.filter((b) => b.id !== id),
    });
    return { ok: true };
  }, []);

  const addTag = React.useCallback((tagName: string): CatalogActionResult => {
    const clean = normalizeTag(tagName);
    if (!clean) {
      return { ok: false, error: "Enter a tag name." };
    }
    const current = readCatalogSnapshot();
    const existing = computeAllTags(current.products, current.customTags);
    if (existing.includes(clean)) {
      return { ok: false, error: `Tag "${clean}" already exists.` };
    }
    writeCatalogSnapshot({
      ...current,
      customTags: [...current.customTags, clean],
    });
    return { ok: true };
  }, []);

  const renameTag = React.useCallback(
    (oldTag: string, newTag: string): CatalogActionResult => {
      const cleanOld = normalizeTag(oldTag);
      const cleanNew = normalizeTag(newTag);
      if (!cleanNew) {
        return { ok: false, error: "New tag name cannot be empty." };
      }
      if (cleanOld === cleanNew) {
        return { ok: true };
      }

      const current = readCatalogSnapshot();
      const updatedProducts = current.products.map((product) => {
        if (!product.tags.some((t) => normalizeTag(t) === cleanOld)) {
          return product;
        }
        const nextTags = Array.from(
          new Set(
            product.tags.map((t) =>
              normalizeTag(t) === cleanOld ? cleanNew : normalizeTag(t)
            )
          )
        );
        return { ...product, tags: nextTags };
      });

      const nextCustomTags = Array.from(
        new Set(
          current.customTags.map((t) =>
            normalizeTag(t) === cleanOld ? cleanNew : normalizeTag(t)
          )
        )
      );

      writeCatalogSnapshot({
        ...current,
        products: updatedProducts,
        customTags: nextCustomTags,
      });

      return { ok: true };
    },
    []
  );

  const deleteTag = React.useCallback((tagName: string): CatalogActionResult => {
    const clean = normalizeTag(tagName);
    const current = readCatalogSnapshot();
    const updatedProducts = current.products.map((product) => {
      if (!product.tags.some((t) => normalizeTag(t) === clean)) {
        return product;
      }
      return {
        ...product,
        tags: product.tags.filter((t) => normalizeTag(t) !== clean),
      };
    });
    writeCatalogSnapshot({
      ...current,
      products: updatedProducts,
      customTags: current.customTags.filter((t) => normalizeTag(t) !== clean),
    });
    return { ok: true };
  }, []);

  const value = React.useMemo<CatalogContextValue>(
    () => ({
      products: storedState.products,
      categories: storedState.categories,
      brands: storedState.brands,
      allTags,
      createProduct,
      updateProduct,
      duplicateProduct,
      setProductStatus,
      bulkImportProducts,
      createCategory,
      updateCategory,
      deleteCategory,
      createBrand,
      updateBrand,
      deleteBrand,
      addTag,
      renameTag,
      deleteTag,
    }),
    [
      storedState.products,
      storedState.categories,
      storedState.brands,
      allTags,
      createProduct,
      updateProduct,
      duplicateProduct,
      setProductStatus,
      bulkImportProducts,
      createCategory,
      updateCategory,
      deleteCategory,
      createBrand,
      updateBrand,
      deleteBrand,
      addTag,
      renameTag,
      deleteTag,
    ]
  );

  return (
    <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>
  );
}

export function useCatalog(): CatalogContextValue {
  const ctx = React.useContext(CatalogContext);
  if (!ctx) {
    throw new Error("useCatalog must be used within a CatalogProvider");
  }
  const isHydrated = useIsHydrated();

  const seededTags = React.useMemo(
    () =>
      computeAllTags(
        SEEDED_CATALOG_STATE.products,
        SEEDED_CATALOG_STATE.customTags
      ),
    []
  );

  return React.useMemo<CatalogContextValue>(() => {
    if (isHydrated) {
      return ctx;
    }
    return {
      ...ctx,
      products: SEEDED_CATALOG_STATE.products,
      categories: SEEDED_CATALOG_STATE.categories,
      brands: SEEDED_CATALOG_STATE.brands,
      allTags: seededTags,
    };
  }, [ctx, isHydrated, seededTags]);
}

"use client";

import * as React from "react";
import { setLiveVariantStock } from "@/context/cart-context";
import { BRANDS, CATEGORIES, PRODUCTS } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  getErrorMessage,
  IS_API_MODE,
} from "@/lib/api-client";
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
  createProduct: (input: ProductInput) => Promise<CatalogResult<Product>>;
  updateProduct: (
    id: string,
    input: ProductInput
  ) => Promise<CatalogResult<Product>>;
  duplicateProduct: (id: string) => Promise<CatalogResult<Product>>;
  setProductStatus: (
    id: string,
    status: ProductStatus
  ) => Promise<CatalogResult<Product>>;
  bulkImportProducts: (
    rows: BulkImportProductRow[]
  ) => Promise<BulkImportResult>;
  createCategory: (input: CategoryInput) => Promise<CatalogResult<Category>>;
  updateCategory: (
    id: string,
    input: CategoryInput
  ) => Promise<CatalogResult<Category>>;
  deleteCategory: (id: string) => Promise<CatalogActionResult>;
  createBrand: (input: BrandInput) => Promise<CatalogResult<Brand>>;
  updateBrand: (id: string, input: BrandInput) => Promise<CatalogResult<Brand>>;
  deleteBrand: (id: string) => Promise<CatalogActionResult>;
  addTag: (tagName: string) => Promise<CatalogActionResult>;
  renameTag: (
    oldTag: string,
    newTag: string
  ) => Promise<CatalogActionResult>;
  deleteTag: (tagName: string) => Promise<CatalogActionResult>;
}

interface BackendVariantOut extends ProductVariant {
  availableStock?: number;
}

interface BackendAdminProductOut extends Omit<Product, "variants"> {
  variants?: BackendVariantOut[];
  defaultVariant?: BackendVariantOut | null;
}

function mapBackendProduct(raw: BackendAdminProductOut): Product {
  const rawVariants = Array.isArray(raw.variants) && raw.variants.length > 0
    ? raw.variants
    : raw.defaultVariant
      ? [raw.defaultVariant]
      : [];

  const variants: ProductVariant[] = rawVariants.map((v) => {
    if (typeof v.availableStock === "number") {
      setLiveVariantStock(v.id, v.availableStock);
    }
    return {
      id: v.id,
      productId: v.productId ?? raw.id,
      sku: v.sku,
      title: v.title,
      priceCents: v.priceCents,
      compareAtCents: v.compareAtCents ?? undefined,
      weightGrams: v.weightGrams ?? 0,
      options: v.options ?? {},
      isDefault: Boolean(v.isDefault),
    };
  });

  return {
    id: raw.id,
    categoryId: raw.categoryId,
    brandId: raw.brandId,
    slug: raw.slug,
    name: raw.name,
    shortDesc: raw.shortDesc ?? "",
    description: raw.description ?? raw.shortDesc ?? "",
    specs: raw.specs ?? {},
    status: raw.status,
    ratingAvg: raw.ratingAvg ?? 0,
    ratingCount: raw.ratingCount ?? 0,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    images: Array.isArray(raw.images) ? raw.images : [],
    variants,
    isFeatured: Boolean(raw.isFeatured),
    isBestSeller: Boolean(raw.isBestSeller),
    isNewArrival: Boolean(raw.isNewArrival),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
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

  const [apiState, setApiState] = React.useState<StoredCatalogState>(
    SEEDED_CATALOG_STATE
  );

  const reloadCatalog = React.useCallback(async () => {
    if (!IS_API_MODE) return;
    const isAdminRoute =
      typeof window !== "undefined" &&
      window.location.pathname.startsWith("/admin");

    if (isAdminRoute) {
      try {
        const [productsRes, categoriesRes, brandsRes] = await Promise.all([
          apiGet<BackendAdminProductOut[]>("/v1/admin/products", {
            realm: "admin",
          }),
          apiGet<Category[]>("/v1/admin/categories", { realm: "admin" }),
          apiGet<Brand[]>("/v1/admin/brands", { realm: "admin" }),
        ]);
        setApiState((prev) => ({
          ...prev,
          products: productsRes.map(mapBackendProduct),
          categories: categoriesRes,
          brands: brandsRes,
        }));
        return;
      } catch {
        // Fall back to public storefront reads (e.g. unauthenticated /admin/login)
      }
    }

    try {
      const [categoriesRes, brandsRes, page1Res] = await Promise.all([
        apiGet<Category[]>("/v1/store/categories", { realm: "customer" }),
        apiGet<Brand[]>("/v1/store/brands", { realm: "customer" }),
        apiGet<{ items: BackendAdminProductOut[]; totalPages?: number }>(
          "/v1/store/products?page_size=50&page=1",
          { realm: "customer" }
        ),
      ]);
      const allItems = [...(page1Res.items ?? [])];
      if ((page1Res.totalPages ?? 1) > 1) {
        const page2Res = await apiGet<{ items: BackendAdminProductOut[] }>(
          "/v1/store/products?page_size=50&page=2",
          { realm: "customer" }
        );
        allItems.push(...(page2Res.items ?? []));
      }
      setApiState((prev) => ({
        ...prev,
        products: allItems.map(mapBackendProduct),
        categories: categoriesRes,
        brands: brandsRes,
      }));
    } catch {
      // Leave current catalog state if backend is unreachable
    }
  }, []);

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    const timer = window.setTimeout(() => {
      void reloadCatalog();
    }, 0);
    const handleAuthChanged = () => {
      void reloadCatalog();
    };
    window.addEventListener("shopmate:auth-changed", handleAuthChanged);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("shopmate:auth-changed", handleAuthChanged);
    };
  }, [reloadCatalog]);

  const activeState = IS_API_MODE ? apiState : storedState;

  const allTags = React.useMemo(
    () => computeAllTags(activeState.products, activeState.customTags),
    [activeState.products, activeState.customTags]
  );

  const createProduct = React.useCallback(
    async (input: ProductInput): Promise<CatalogResult<Product>> => {
      const name = input.name.trim();
      const slug = slugifyValue(input.slug || name);
      if (!name) {
        return { ok: false, error: "Product name is required." };
      }
      if (!slug) {
        return { ok: false, error: "Product slug is required." };
      }
      if (input.variants.length === 0) {
        return { ok: false, error: "Add at least one variant with a SKU." };
      }

      if (IS_API_MODE) {
        try {
          const created = await apiPost<BackendAdminProductOut>(
            "/v1/admin/products",
            {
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
              isFeatured: Boolean(input.isFeatured),
              isBestSeller: Boolean(input.isBestSeller),
              isNewArrival: Boolean(input.isNewArrival),
              variants: input.variants.map((v, idx) => ({
                sku: v.sku.trim().toUpperCase(),
                title: v.title.trim(),
                priceCents: Math.max(0, Math.round(v.priceCents)),
                compareAtCents:
                  typeof v.compareAtCents === "number" && v.compareAtCents > 0
                    ? Math.round(v.compareAtCents)
                    : null,
                weightGrams: Math.max(0, Math.round(v.weightGrams || 0)),
                options: v.options ?? {},
                isDefault:
                  input.variants.some((x) => x.isDefault)
                    ? Boolean(v.isDefault)
                    : idx === 0,
              })),
            },
            { realm: "admin" }
          );
          const mapped = mapBackendProduct(created);
          setApiState((prev) => ({
            ...prev,
            products: [mapped, ...prev.products],
          }));
          return { ok: true, data: mapped };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to create product."),
          };
        }
      }

      const current = readCatalogSnapshot();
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
    async (
      id: string,
      input: ProductInput
    ): Promise<CatalogResult<Product>> => {
      const name = input.name.trim();
      const slug = slugifyValue(input.slug || name);
      if (!name) {
        return { ok: false, error: "Product name is required." };
      }
      if (!slug) {
        return { ok: false, error: "Product slug is required." };
      }
      if (input.variants.length === 0) {
        return { ok: false, error: "At least one variant is required." };
      }

      if (IS_API_MODE) {
        try {
          const updatedRaw = await apiPatch<BackendAdminProductOut>(
            `/v1/admin/products/${encodeURIComponent(id)}`,
            {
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
              isFeatured: Boolean(input.isFeatured),
              isBestSeller: Boolean(input.isBestSeller),
              isNewArrival: Boolean(input.isNewArrival),
              variants: input.variants.map((v, idx) => ({
                id: v.id || undefined,
                sku: v.sku.trim().toUpperCase(),
                title: v.title.trim(),
                priceCents: Math.max(0, Math.round(v.priceCents)),
                compareAtCents:
                  typeof v.compareAtCents === "number" && v.compareAtCents > 0
                    ? Math.round(v.compareAtCents)
                    : null,
                weightGrams: Math.max(0, Math.round(v.weightGrams || 0)),
                options: v.options ?? {},
                isDefault:
                  input.variants.some((x) => x.isDefault)
                    ? Boolean(v.isDefault)
                    : idx === 0,
              })),
            },
            { realm: "admin" }
          );
          const mapped = mapBackendProduct(updatedRaw);
          setApiState((prev) => ({
            ...prev,
            products: prev.products.map((p) => (p.id === id ? mapped : p)),
          }));
          return { ok: true, data: mapped };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update product."),
          };
        }
      }

      const current = readCatalogSnapshot();
      const existing = current.products.find((p) => p.id === id);
      if (!existing) {
        return { ok: false, error: "Product not found." };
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
    async (id: string): Promise<CatalogResult<Product>> => {
      if (IS_API_MODE) {
        try {
          const duplicatedRaw = await apiPost<BackendAdminProductOut>(
            `/v1/admin/products/${encodeURIComponent(id)}/duplicate`,
            {},
            { realm: "admin" }
          );
          const mapped = mapBackendProduct(duplicatedRaw);
          setApiState((prev) => ({
            ...prev,
            products: [mapped, ...prev.products],
          }));
          return { ok: true, data: mapped };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to duplicate product."),
          };
        }
      }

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
    async (
      id: string,
      status: ProductStatus
    ): Promise<CatalogResult<Product>> => {
      if (IS_API_MODE) {
        try {
          const updatedRaw = await apiPatch<BackendAdminProductOut>(
            `/v1/admin/products/${encodeURIComponent(id)}/status`,
            { status },
            { realm: "admin" }
          );
          const mapped = mapBackendProduct(updatedRaw);
          setApiState((prev) => ({
            ...prev,
            products: prev.products.map((p) => (p.id === id ? mapped : p)),
          }));
          return { ok: true, data: mapped };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update product status."),
          };
        }
      }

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
    async (rows: BulkImportProductRow[]): Promise<BulkImportResult> => {
      if (IS_API_MODE) {
        const categoryBySlug = new Map(
          apiState.categories.map((c) => [c.slug.toLowerCase(), c])
        );
        const brandBySlug = new Map(
          apiState.brands.map((b) => [b.slug.toLowerCase(), b])
        );
        const usedSkus = new Set(
          apiState.products.flatMap((p) =>
            p.variants.map((v) => v.sku.toUpperCase())
          )
        );
        const usedSlugs = new Set(
          apiState.products.map((p) => p.slug.toLowerCase())
        );

        const payloadProducts: Record<string, unknown>[] = [];
        const errors: string[] = [];
        let skippedCount = 0;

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

          payloadProducts.push({
            categoryId: cat.id,
            brandId: brand.id,
            slug: finalSlug,
            name: row.name.trim(),
            shortDesc:
              row.shortDesc?.trim() ||
              `Imported ${brand.name} product in ${cat.name}.`,
            description:
              row.shortDesc?.trim() ||
              `${row.name.trim()} imported into ${cat.name}.`,
            specs: { Category: cat.name, Brand: brand.name },
            status: row.status,
            tags: ["imported", cat.slug],
            images: [
              {
                id: `img-csv-${index}`,
                url: "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=80",
                alt: row.name.trim(),
                sortOrder: 1,
                isPrimary: true,
              },
            ],
            isFeatured: false,
            isBestSeller: false,
            isNewArrival: true,
            variants: [
              {
                sku: cleanSku,
                title: "Standard Edition",
                priceCents,
                weightGrams: 500,
                options: { Edition: "Standard" },
                isDefault: true,
              },
            ],
          });
        });

        if (payloadProducts.length === 0) {
          return { createdCount: 0, skippedCount, errors };
        }

        try {
          const createdRaw = await apiPost<BackendAdminProductOut[]>(
            "/v1/admin/products/bulk-import",
            { products: payloadProducts },
            { realm: "admin" }
          );
          const created = createdRaw.map(mapBackendProduct);
          setApiState((prev) => ({
            ...prev,
            products: [...created, ...prev.products],
          }));
          return { createdCount: created.length, skippedCount, errors };
        } catch (err) {
          return {
            createdCount: 0,
            skippedCount: rows.length,
            errors: [getErrorMessage(err, "Bulk import failed.")],
          };
        }
      }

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
    [apiState.brands, apiState.categories, apiState.products]
  );

  const createCategory = React.useCallback(
    async (input: CategoryInput): Promise<CatalogResult<Category>> => {
      const name = input.name.trim();
      const slug = slugifyValue(input.slug || name);
      if (!name || !slug) {
        return { ok: false, error: "Category name and slug are required." };
      }

      if (IS_API_MODE) {
        try {
          const created = await apiPost<Category>(
            "/v1/admin/categories",
            {
              name,
              slug,
              parentId: input.parentId || null,
              description: input.description.trim(),
              imageUrl:
                input.imageUrl.trim() ||
                "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80",
            },
            { realm: "admin" }
          );
          setApiState((prev) => ({
            ...prev,
            categories: [...prev.categories, created],
          }));
          return { ok: true, data: created };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to create category."),
          };
        }
      }

      const current = readCatalogSnapshot();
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
    async (
      id: string,
      input: CategoryInput
    ): Promise<CatalogResult<Category>> => {
      const name = input.name.trim();
      const slug = slugifyValue(input.slug || name);
      if (!name || !slug) {
        return { ok: false, error: "Category name and slug are required." };
      }
      if (input.parentId === id) {
        return { ok: false, error: "A category cannot be its own parent." };
      }

      if (IS_API_MODE) {
        try {
          const updated = await apiPatch<Category>(
            `/v1/admin/categories/${encodeURIComponent(id)}`,
            {
              name,
              slug,
              parentId: input.parentId || null,
              description: input.description.trim(),
              imageUrl: input.imageUrl.trim() || undefined,
            },
            { realm: "admin" }
          );
          setApiState((prev) => ({
            ...prev,
            categories: prev.categories.map((c) => (c.id === id ? updated : c)),
          }));
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update category."),
          };
        }
      }

      const current = readCatalogSnapshot();
      const target = current.categories.find((c) => c.id === id);
      if (!target) {
        return { ok: false, error: "Category not found." };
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
    async (id: string): Promise<CatalogActionResult> => {
      if (IS_API_MODE) {
        try {
          await apiDelete(`/v1/admin/categories/${encodeURIComponent(id)}`, {
            realm: "admin",
          });
          setApiState((prev) => ({
            ...prev,
            categories: prev.categories.filter((c) => c.id !== id),
          }));
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to delete category."),
          };
        }
      }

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
    async (input: BrandInput): Promise<CatalogResult<Brand>> => {
      const name = input.name.trim();
      const slug = slugifyValue(input.slug || name);
      if (!name || !slug) {
        return { ok: false, error: "Brand name and slug are required." };
      }

      if (IS_API_MODE) {
        try {
          const created = await apiPost<Brand>(
            "/v1/admin/brands",
            {
              name,
              slug,
              description: input.description?.trim() || null,
              websiteUrl: input.websiteUrl?.trim() || null,
              logoUrl: input.logoUrl?.trim() || null,
            },
            { realm: "admin" }
          );
          setApiState((prev) => ({
            ...prev,
            brands: [...prev.brands, created],
          }));
          return { ok: true, data: created };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to create brand."),
          };
        }
      }

      const current = readCatalogSnapshot();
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
    async (id: string, input: BrandInput): Promise<CatalogResult<Brand>> => {
      const name = input.name.trim();
      const slug = slugifyValue(input.slug || name);
      if (!name || !slug) {
        return { ok: false, error: "Brand name and slug are required." };
      }

      if (IS_API_MODE) {
        try {
          const updated = await apiPatch<Brand>(
            `/v1/admin/brands/${encodeURIComponent(id)}`,
            {
              name,
              slug,
              description: input.description?.trim() || null,
              websiteUrl: input.websiteUrl?.trim() || null,
              logoUrl: input.logoUrl?.trim() || null,
            },
            { realm: "admin" }
          );
          setApiState((prev) => ({
            ...prev,
            brands: prev.brands.map((b) => (b.id === id ? updated : b)),
          }));
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update brand."),
          };
        }
      }

      const current = readCatalogSnapshot();
      const target = current.brands.find((b) => b.id === id);
      if (!target) {
        return { ok: false, error: "Brand not found." };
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

  const deleteBrand = React.useCallback(
    async (id: string): Promise<CatalogActionResult> => {
      if (IS_API_MODE) {
        try {
          await apiDelete(`/v1/admin/brands/${encodeURIComponent(id)}`, {
            realm: "admin",
          });
          setApiState((prev) => ({
            ...prev,
            brands: prev.brands.filter((b) => b.id !== id),
          }));
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to delete brand."),
          };
        }
      }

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

  const addTag = React.useCallback(
    async (tagName: string): Promise<CatalogActionResult> => {
      const clean = normalizeTag(tagName);
      if (!clean) {
        return { ok: false, error: "Enter a tag name." };
      }
      if (IS_API_MODE) {
        const existing = computeAllTags(apiState.products, apiState.customTags);
        if (existing.includes(clean)) {
          return { ok: false, error: `Tag "${clean}" already exists.` };
        }
        setApiState((prev) => ({
          ...prev,
          customTags: [...prev.customTags, clean],
        }));
        return { ok: true };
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
    },
    [apiState.customTags, apiState.products]
  );

  const renameTag = React.useCallback(
    async (oldTag: string, newTag: string): Promise<CatalogActionResult> => {
      const cleanOld = normalizeTag(oldTag);
      const cleanNew = normalizeTag(newTag);
      if (!cleanNew) {
        return { ok: false, error: "New tag name cannot be empty." };
      }
      if (cleanOld === cleanNew) {
        return { ok: true };
      }

      if (IS_API_MODE) {
        try {
          const affected = apiState.products.filter((p) =>
            p.tags.some((t) => normalizeTag(t) === cleanOld)
          );
          const patched = await Promise.all(
            affected.map(async (p) => {
              const nextTags = Array.from(
                new Set(
                  p.tags.map((t) =>
                    normalizeTag(t) === cleanOld ? cleanNew : normalizeTag(t)
                  )
                )
              );
              const updated = await apiPatch<BackendAdminProductOut>(
                `/v1/admin/products/${encodeURIComponent(p.id)}`,
                { tags: nextTags },
                { realm: "admin" }
              );
              return mapBackendProduct(updated);
            })
          );
          const patchedMap = new Map(patched.map((p) => [p.id, p]));
          setApiState((prev) => ({
            ...prev,
            products: prev.products.map((p) => patchedMap.get(p.id) ?? p),
            customTags: Array.from(
              new Set(
                prev.customTags.map((t) =>
                  normalizeTag(t) === cleanOld ? cleanNew : normalizeTag(t)
                )
              )
            ),
          }));
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to rename tag."),
          };
        }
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
    [apiState.products]
  );

  const deleteTag = React.useCallback(
    async (tagName: string): Promise<CatalogActionResult> => {
      const clean = normalizeTag(tagName);
      if (IS_API_MODE) {
        try {
          const affected = apiState.products.filter((p) =>
            p.tags.some((t) => normalizeTag(t) === clean)
          );
          const patched = await Promise.all(
            affected.map(async (p) => {
              const nextTags = p.tags.filter((t) => normalizeTag(t) !== clean);
              const updated = await apiPatch<BackendAdminProductOut>(
                `/v1/admin/products/${encodeURIComponent(p.id)}`,
                { tags: nextTags },
                { realm: "admin" }
              );
              return mapBackendProduct(updated);
            })
          );
          const patchedMap = new Map(patched.map((p) => [p.id, p]));
          setApiState((prev) => ({
            ...prev,
            products: prev.products.map((p) => patchedMap.get(p.id) ?? p),
            customTags: prev.customTags.filter((t) => normalizeTag(t) !== clean),
          }));
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to delete tag."),
          };
        }
      }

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
    },
    [apiState.products]
  );

  const value = React.useMemo<CatalogContextValue>(
    () => ({
      products: activeState.products,
      categories: activeState.categories,
      brands: activeState.brands,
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
      activeState.products,
      activeState.categories,
      activeState.brands,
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

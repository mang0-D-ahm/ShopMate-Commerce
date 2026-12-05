import { mockDb } from "@/data/mock-db";
import type {
  Address,
  AdminDashboardKpis,
  AiSurface,
  AiUsageRecord,
  AuditLog,
  Banner,
  Brand,
  Category,
  CmsPage,
  FaqItem,
  InventoryLevel,
  InventoryMovement,
  Order,
  OrderStatus,
  PaymentStatus,
  Product,
  ProductQueryFilters,
  ProductQuestion,
  ProductVariant,
  ReturnRequest,
  Review,
  ReviewStatus,
  Shipment,
  ShippingMethod,
  SupportTicket,
  TicketStatus,
  UserProfile,
  Warehouse,
} from "@/types/commerce";

export interface VariantWarehouseStock {
  warehouseId: string;
  code: string;
  name: string;
  city: string;
  state: string;
  available: number;
  reorderPoint: number;
}

export interface ProductDetailPayload {
  product: Product;
  category: Category | null;
  parentCategory: Category | null;
  brand: Brand | null;
  reviews: Review[];
  questions: ProductQuestion[];
  availableStockByVariant: Record<string, number>;
  reorderPointByVariant: Record<string, number>;
  warehouseStockByVariant: Record<string, VariantWarehouseStock[]>;
  relatedProducts: Product[];
}

export interface SearchTypeaheadResult {
  products: Product[];
  categories: Category[];
  totalProducts: number;
}

export interface CategoryDetailPayload {
  category: Category;
  parentCategory: Category | null;
  subcategories: Category[];
}

export interface OrderTrackingPayload {
  order: Order;
  shipments: Shipment[];
}

export interface EnrichedInventoryLevel extends InventoryLevel {
  product: Product | null;
  variant: ProductVariant | null;
  warehouse: Warehouse | null;
  available: number;
  isLowStock: boolean;
}

export interface AiUsageSummary {
  totalRequests: number;
  totalTokens: number;
  totalCostCents: number;
  bySurface: Record<AiSurface, { requests: number; tokens: number; costCents: number }>;
}

function getAvailableStockForVariant(variantId: string): number {
  return mockDb.inventoryLevels
    .filter((row) => row.variantId === variantId)
    .reduce((sum, row) => sum + Math.max(0, row.onHand - row.reserved), 0);
}

function getDefaultVariantPrice(product: Product): number {
  const defaultVariant =
    product.variants.find((v) => v.isDefault) ?? product.variants[0];
  return defaultVariant ? defaultVariant.priceCents : 0;
}

function resolveMatchingCategoryIds(categorySlug?: string, categoryId?: string): Set<string> | null {
  let rootId = categoryId;
  if (!rootId && categorySlug) {
    const matched = mockDb.categories.find(
      (cat) => cat.slug.toLowerCase() === categorySlug.toLowerCase()
    );
    if (!matched) {
      return new Set<string>();
    }
    rootId = matched.id;
  }
  if (!rootId) {
    return null;
  }
  const ids = new Set<string>([rootId]);
  for (const cat of mockDb.categories) {
    if (cat.parentId === rootId) {
      ids.add(cat.id);
    }
  }
  return ids;
}

export const mockApi = {
  store: {
    async getProducts(filters: ProductQueryFilters = {}): Promise<Product[]> {
      const targetStatus = filters.status ?? "active";
      const categoryIds = resolveMatchingCategoryIds(
        filters.categorySlug,
        filters.categoryId
      );

      let brandId = filters.brandId;
      if (!brandId && filters.brandSlug) {
        const brand = mockDb.brands.find(
          (b) => b.slug.toLowerCase() === filters.brandSlug?.toLowerCase()
        );
        if (!brand) {
          return [];
        }
        brandId = brand.id;
      }

      const brandIdSet =
        filters.brandIds && filters.brandIds.length > 0
          ? new Set(filters.brandIds)
          : null;

      const q = (filters.q ?? filters.query)?.trim().toLowerCase() ?? "";

      const brandNameById = new Map(
        mockDb.brands.map((b) => [b.id, b.name.toLowerCase()])
      );
      const categoryById = new Map(mockDb.categories.map((c) => [c.id, c]));

      const filtered = mockDb.products.filter((product) => {
        if (product.status !== targetStatus) return false;
        if (categoryIds && !categoryIds.has(product.categoryId)) return false;
        if (brandId && product.brandId !== brandId) return false;
        if (brandIdSet && !brandIdSet.has(product.brandId)) return false;
        if (filters.featuredOnly && !product.isFeatured) return false;
        if (filters.bestSellerOnly && !product.isBestSeller) return false;
        if (filters.newArrivalOnly && !product.isNewArrival) return false;
        if (
          typeof filters.minRating === "number" &&
          product.ratingAvg < filters.minRating
        ) {
          return false;
        }

        const basePrice = getDefaultVariantPrice(product);
        if (
          typeof filters.minPriceCents === "number" &&
          basePrice < filters.minPriceCents
        ) {
          return false;
        }
        if (
          typeof filters.maxPriceCents === "number" &&
          basePrice > filters.maxPriceCents
        ) {
          return false;
        }

        if (filters.inStockOnly) {
          const totalAvailable = product.variants.reduce(
            (sum, v) => sum + getAvailableStockForVariant(v.id),
            0
          );
          if (totalAvailable <= 0) return false;
        }

        if (q) {
          const brandName = brandNameById.get(product.brandId) ?? "";
          const cat = categoryById.get(product.categoryId);
          const parentCat = cat?.parentId
            ? categoryById.get(cat.parentId)
            : undefined;
          const haystack = [
            product.name,
            product.shortDesc,
            product.description,
            brandName,
            cat?.name.toLowerCase() ?? "",
            parentCat?.name.toLowerCase() ?? "",
            ...product.tags,
            ...product.variants.map((v) => v.sku),
          ]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }

        return true;
      });

      const sorted = [...filtered];
      switch (filters.sort) {
        case "best_selling":
          sorted.sort((a, b) => {
            const bestA = a.isBestSeller ? 1 : 0;
            const bestB = b.isBestSeller ? 1 : 0;
            return bestB - bestA || b.ratingCount - a.ratingCount;
          });
          break;
        case "price_asc":
          sorted.sort((a, b) => getDefaultVariantPrice(a) - getDefaultVariantPrice(b));
          break;
        case "price_desc":
          sorted.sort((a, b) => getDefaultVariantPrice(b) - getDefaultVariantPrice(a));
          break;
        case "rating":
          sorted.sort((a, b) => b.ratingAvg - a.ratingAvg || b.ratingCount - a.ratingCount);
          break;
        case "newest":
          sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          break;
        case "featured":
        default:
          sorted.sort((a, b) => {
            const scoreA = (a.isFeatured ? 2 : 0) + (a.isBestSeller ? 1 : 0);
            const scoreB = (b.isFeatured ? 2 : 0) + (b.isBestSeller ? 1 : 0);
            return scoreB - scoreA || b.ratingCount - a.ratingCount;
          });
          break;
      }

      return sorted;
    },

    async getProductBySlug(slug: string): Promise<ProductDetailPayload | null> {
      const product = mockDb.products.find(
        (p) => p.slug.toLowerCase() === slug.toLowerCase()
      );
      if (!product) {
        return null;
      }

      const category =
        mockDb.categories.find((c) => c.id === product.categoryId) ?? null;
      const parentCategory = category?.parentId
        ? mockDb.categories.find((c) => c.id === category.parentId) ?? null
        : null;
      const brand = mockDb.brands.find((b) => b.id === product.brandId) ?? null;
      const reviews = mockDb.reviews.filter(
        (r) => r.productId === product.id && r.status === "approved"
      );
      const questions = mockDb.productQuestions.filter(
        (q) => q.productId === product.id
      );

      const warehouseById = new Map(mockDb.warehouses.map((w) => [w.id, w]));
      const availableStockByVariant: Record<string, number> = {};
      const reorderPointByVariant: Record<string, number> = {};
      const warehouseStockByVariant: Record<string, VariantWarehouseStock[]> = {};

      for (const variant of product.variants) {
        const levels = mockDb.inventoryLevels.filter(
          (lvl) => lvl.variantId === variant.id
        );
        const breakdown: VariantWarehouseStock[] = levels.map((lvl) => {
          const wh = warehouseById.get(lvl.warehouseId);
          return {
            warehouseId: lvl.warehouseId,
            code: wh?.code ?? lvl.warehouseId,
            name: wh?.name ?? "US Warehouse",
            city: wh?.city ?? "Newark",
            state: wh?.state ?? "NJ",
            available: Math.max(0, lvl.onHand - lvl.reserved),
            reorderPoint: lvl.reorderPoint,
          };
        });

        warehouseStockByVariant[variant.id] = breakdown;
        availableStockByVariant[variant.id] = breakdown.reduce(
          (sum, row) => sum + row.available,
          0
        );
        reorderPointByVariant[variant.id] = breakdown.reduce(
          (max, row) => Math.max(max, row.reorderPoint),
          0
        );
      }

      // Related products: same subcategory -> same root parent -> active backfill (up to 4)
      const siblingCategoryIds = parentCategory
        ? new Set(
            mockDb.categories
              .filter((c) => c.parentId === parentCategory.id)
              .map((c) => c.id)
          )
        : new Set<string>([product.categoryId]);

      const activeOthers = mockDb.products.filter(
        (p) => p.id !== product.id && p.status === "active"
      );
      const sameCategory = activeOthers.filter(
        (p) => p.categoryId === product.categoryId
      );
      const sameParent = activeOthers.filter(
        (p) =>
          p.categoryId !== product.categoryId &&
          siblingCategoryIds.has(p.categoryId)
      );
      const fallbackOthers = activeOthers.filter(
        (p) =>
          p.categoryId !== product.categoryId &&
          !siblingCategoryIds.has(p.categoryId)
      );

      const relatedProducts = [
        ...sameCategory,
        ...sameParent,
        ...fallbackOthers,
      ].slice(0, 4);

      return {
        product,
        category,
        parentCategory,
        brand,
        reviews,
        questions,
        availableStockByVariant,
        reorderPointByVariant,
        warehouseStockByVariant,
        relatedProducts,
      };
    },

    async getCategories(options?: {
      rootOnly?: boolean;
      parentId?: string | null;
    }): Promise<Category[]> {
      let rows = [...mockDb.categories];
      if (options?.rootOnly) {
        rows = rows.filter((c) => c.parentId === null);
      } else if (options && options.parentId !== undefined) {
        rows = rows.filter((c) => c.parentId === options.parentId);
      }
      return rows.sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
    },

    async getCategoryBySlug(slug: string): Promise<CategoryDetailPayload | null> {
      const category = mockDb.categories.find(
        (c) => c.slug.toLowerCase() === slug.toLowerCase()
      );
      if (!category) return null;

      const parentCategory = category.parentId
        ? mockDb.categories.find((c) => c.id === category.parentId) ?? null
        : null;
      const subcategories = mockDb.categories
        .filter((c) => c.parentId === category.id)
        .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));

      return { category, parentCategory, subcategories };
    },

    async getBrands(): Promise<Brand[]> {
      return [...mockDb.brands];
    },

    async searchProducts(q: string, limit = 5): Promise<SearchTypeaheadResult> {
      const trimmed = q.trim();
      if (!trimmed) {
        return { products: [], categories: [], totalProducts: 0 };
      }

      const lower = trimmed.toLowerCase();
      const matchingCategories = mockDb.categories
        .filter(
          (c) =>
            c.name.toLowerCase().includes(lower) ||
            c.description.toLowerCase().includes(lower)
        )
        .slice(0, 6);

      const matchingProducts = await mockApi.store.getProducts({ q: trimmed });

      return {
        products: matchingProducts.slice(0, limit),
        categories: matchingCategories,
        totalProducts: matchingProducts.length,
      };
    },

    async getShippingMethods(): Promise<ShippingMethod[]> {
      return [...mockDb.shippingMethods];
    },

    async trackOrder(
      orderNumber: string,
      email?: string
    ): Promise<OrderTrackingPayload | null> {
      const normalizedOrder = orderNumber.trim().toUpperCase();
      const order = mockDb.orders.find(
        (o) => o.orderNumber.toUpperCase() === normalizedOrder
      );
      if (!order) {
        return null;
      }
      if (
        email &&
        order.customerEmail.toLowerCase() !== email.trim().toLowerCase()
      ) {
        return null;
      }
      const shipments = mockDb.shipments.filter((s) => s.orderId === order.id);
      return { order, shipments };
    },

    async getCmsPage(slug: string): Promise<CmsPage | null> {
      const page = mockDb.cmsPages.find(
        (p) => p.slug.toLowerCase() === slug.toLowerCase() && p.isPublished
      );
      return page ?? null;
    },

    async getBanners(placement?: Banner["placement"]): Promise<Banner[]> {
      return mockDb.banners
        .filter((b) => b.isActive && (!placement || b.placement === placement))
        .sort((a, b) => a.sortOrder - b.sortOrder);
    },

    async getFaqs(category?: string): Promise<FaqItem[]> {
      return mockDb.faqItems
        .filter(
          (f) =>
            f.isPublished &&
            (!category || f.category.toLowerCase() === category.toLowerCase())
        )
        .sort((a, b) => a.sortOrder - b.sortOrder);
    },
  },

  account: {
    async getProfile(customerId = "cust-01"): Promise<UserProfile | null> {
      return (
        mockDb.users.find(
          (u) => u.id === customerId && u.userType === "customer"
        ) ?? null
      );
    },

    async getAddresses(customerId = "cust-01"): Promise<Address[]> {
      return mockDb.addresses.filter((a) => a.userId === customerId);
    },

    async getOrders(customerId = "cust-01"): Promise<Order[]> {
      return mockDb.orders
        .filter((o) => o.customerId === customerId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async getOrderByNumber(
      orderNumber: string,
      customerId?: string
    ): Promise<OrderTrackingPayload | null> {
      const order = mockDb.orders.find(
        (o) =>
          o.orderNumber.toUpperCase() === orderNumber.trim().toUpperCase() &&
          (!customerId || o.customerId === customerId)
      );
      if (!order) return null;
      const shipments = mockDb.shipments.filter((s) => s.orderId === order.id);
      return { order, shipments };
    },

    async getReturns(customerId = "cust-01"): Promise<ReturnRequest[]> {
      return mockDb.returnRequests
        .filter((r) => r.customerId === customerId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async getTickets(customerId = "cust-01"): Promise<SupportTicket[]> {
      return mockDb.supportTickets
        .filter((t) => t.customerId === customerId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
  },

  admin: {
    async getDashboardKpis(): Promise<AdminDashboardKpis> {
      const validOrders = mockDb.orders.filter((o) => o.status !== "cancelled");
      const grossRevenueCents = validOrders.reduce(
        (sum, o) => sum + o.totalCents,
        0
      );
      const totalOrders = mockDb.orders.length;
      const activeOrders = mockDb.orders.filter(
        (o) =>
          o.status !== "completed" &&
          o.status !== "cancelled" &&
          o.status !== "delivered"
      ).length;
      const averageOrderValueCents =
        validOrders.length > 0
          ? Math.round(grossRevenueCents / validOrders.length)
          : 0;

      const lowStockVariantIds = new Set(
        mockDb.inventoryLevels
          .filter((lvl) => lvl.onHand - lvl.reserved <= lvl.reorderPoint)
          .map((lvl) => lvl.variantId)
      );

      const openReturnsCount = mockDb.returnRequests.filter(
        (r) => r.status !== "refunded" && r.status !== "rejected" && r.status !== "closed"
      ).length;

      const openTicketsCount = mockDb.supportTickets.filter(
        (t) => t.status !== "resolved" && t.status !== "closed"
      ).length;

      const pendingReviewsCount = mockDb.reviews.filter(
        (r) => r.status === "pending" || r.status === "flagged"
      ).length;

      return {
        grossRevenueCents,
        totalOrders,
        activeOrders,
        averageOrderValueCents,
        lowStockSkuCount: lowStockVariantIds.size,
        openReturnsCount,
        openTicketsCount,
        pendingReviewsCount,
      };
    },

    async getOrders(filters?: {
      status?: OrderStatus;
      paymentStatus?: PaymentStatus;
      query?: string;
    }): Promise<Order[]> {
      const q = filters?.query?.trim().toLowerCase() ?? "";
      return mockDb.orders
        .filter((o) => {
          if (filters?.status && o.status !== filters.status) return false;
          if (filters?.paymentStatus && o.paymentStatus !== filters.paymentStatus) {
            return false;
          }
          if (q) {
            const matches =
              o.orderNumber.toLowerCase().includes(q) ||
              o.customerName.toLowerCase().includes(q) ||
              o.customerEmail.toLowerCase().includes(q);
            if (!matches) return false;
          }
          return true;
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async getShipments(): Promise<Shipment[]> {
      return [...mockDb.shipments].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
    },

    async getReturns(): Promise<ReturnRequest[]> {
      return [...mockDb.returnRequests].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
    },

    async getWarehouses(): Promise<Warehouse[]> {
      return [...mockDb.warehouses];
    },

    async getInventoryLevels(filters?: {
      warehouseId?: string;
      lowStockOnly?: boolean;
    }): Promise<EnrichedInventoryLevel[]> {
      const productById = new Map(mockDb.products.map((p) => [p.id, p]));
      const variantById = new Map(mockDb.variants.map((v) => [v.id, v]));
      const warehouseById = new Map(mockDb.warehouses.map((w) => [w.id, w]));

      return mockDb.inventoryLevels
        .filter(
          (lvl) => !filters?.warehouseId || lvl.warehouseId === filters.warehouseId
        )
        .map((lvl) => {
          const variant = variantById.get(lvl.variantId) ?? null;
          const product = variant ? productById.get(variant.productId) ?? null : null;
          const warehouse = warehouseById.get(lvl.warehouseId) ?? null;
          const available = Math.max(0, lvl.onHand - lvl.reserved);
          const isLowStock = available <= lvl.reorderPoint;
          return {
            ...lvl,
            product,
            variant,
            warehouse,
            available,
            isLowStock,
          };
        })
        .filter((row) => !filters?.lowStockOnly || row.isLowStock);
    },

    async getInventoryMovements(warehouseId?: string): Promise<InventoryMovement[]> {
      return mockDb.inventoryMovements
        .filter((m) => !warehouseId || m.warehouseId === warehouseId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async getUsers(userType?: "customer" | "staff"): Promise<UserProfile[]> {
      return mockDb.users.filter((u) => !userType || u.userType === userType);
    },

    async getReviews(status?: ReviewStatus): Promise<Review[]> {
      return mockDb.reviews
        .filter((r) => !status || r.status === status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async getTickets(status?: TicketStatus): Promise<SupportTicket[]> {
      return mockDb.supportTickets
        .filter((t) => !status || t.status === status)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    async getCmsPages(): Promise<CmsPage[]> {
      return [...mockDb.cmsPages];
    },

    async getAuditLogs(limit?: number): Promise<AuditLog[]> {
      const sorted = [...mockDb.auditLogs].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
      return typeof limit === "number" ? sorted.slice(0, limit) : sorted;
    },

    async getAiUsage(surface?: AiSurface): Promise<AiUsageRecord[]> {
      return mockDb.aiUsageRecords
        .filter((r) => !surface || r.surface === surface)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
  },

  ai: {
    async getUsageRecords(surface?: AiSurface): Promise<AiUsageRecord[]> {
      return mockApi.admin.getAiUsage(surface);
    },

    async getUsageSummary(): Promise<AiUsageSummary> {
      const bySurface: AiUsageSummary["bySurface"] = {
        storefront: { requests: 0, tokens: 0, costCents: 0 },
        customer: { requests: 0, tokens: 0, costCents: 0 },
        admin: { requests: 0, tokens: 0, costCents: 0 },
      };

      let totalRequests = 0;
      let totalTokens = 0;
      let totalCostCents = 0;

      for (const rec of mockDb.aiUsageRecords) {
        totalRequests += 1;
        totalTokens += rec.totalTokens;
        totalCostCents += rec.estimatedCostCents;
        bySurface[rec.surface].requests += 1;
        bySurface[rec.surface].tokens += rec.totalTokens;
        bySurface[rec.surface].costCents += rec.estimatedCostCents;
      }

      return { totalRequests, totalTokens, totalCostCents, bySurface };
    },

    async queryAssistant(
      surface: AiSurface,
      prompt: string
    ): Promise<{ surface: AiSurface; reply: string; suggestedActions: string[] }> {
      const cleanPrompt = prompt.trim();
      const surfaceLabel =
        surface === "storefront"
          ? "Storefront Shopping Advisor"
          : surface === "customer"
            ? "Customer Order Concierge"
            : "Admin Operations Copilot";

      return {
        surface,
        reply: `[${surfaceLabel}] Mock response ready for: "${cleanPrompt || "General inquiry"}".`,
        suggestedActions:
          surface === "storefront"
            ? ["Compare top-rated items", "Filter by in-stock"]
            : surface === "customer"
              ? ["Track order SM-100245", "Start return request"]
              : ["Inspect low-stock SKUs", "Review open escalations"],
      };
    },
  },
};

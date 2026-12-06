import {
  BRANDS,
  CATEGORIES,
  INVENTORY_LEVELS,
  INVENTORY_MOVEMENTS,
  PRODUCTS,
  WAREHOUSES,
} from "./mock-catalog";
import {
  ADDRESSES,
  ORDERS,
  RETURN_REQUESTS,
  SHIPMENTS,
  SHIPPING_METHODS,
  USERS,
} from "./mock-commerce";
import {
  AI_USAGE_RECORDS,
  AUDIT_LOGS,
  BANNERS,
  CMS_PAGES,
  FAQ_ITEMS,
  PRODUCT_QUESTIONS,
  REVIEWS,
  SUPPORT_TICKETS,
} from "./mock-community";

export {
  ADDRESSES,
  AI_USAGE_RECORDS,
  AUDIT_LOGS,
  BANNERS,
  BRANDS,
  CATEGORIES,
  CMS_PAGES,
  FAQ_ITEMS,
  INVENTORY_LEVELS,
  INVENTORY_MOVEMENTS,
  ORDERS,
  PRODUCT_QUESTIONS,
  PRODUCTS,
  RETURN_REQUESTS,
  REVIEWS,
  SHIPMENTS,
  SHIPPING_METHODS,
  SUPPORT_TICKETS,
  USERS,
  WAREHOUSES,
};

export const VARIANTS = PRODUCTS.flatMap((product) => product.variants);

export const DEMO_CREDENTIALS = {
  customer: {
    email: "customer@example.com",
    password: "ShopMateDemo123!",
  },
  staff: {
    email: "superadmin@example.com",
    password: "AdminShopMate123!",
  },
} as const;

export const mockDb = {
  categories: CATEGORIES,
  brands: BRANDS,
  products: PRODUCTS,
  variants: VARIANTS,
  warehouses: WAREHOUSES,
  inventoryLevels: INVENTORY_LEVELS,
  inventoryMovements: INVENTORY_MOVEMENTS,
  users: USERS,
  addresses: ADDRESSES,
  shippingMethods: SHIPPING_METHODS,
  orders: ORDERS,
  shipments: SHIPMENTS,
  returnRequests: RETURN_REQUESTS,
  reviews: REVIEWS,
  productQuestions: PRODUCT_QUESTIONS,
  supportTickets: SUPPORT_TICKETS,
  cmsPages: CMS_PAGES,
  banners: BANNERS,
  faqItems: FAQ_ITEMS,
  aiUsageRecords: AI_USAGE_RECORDS,
  auditLogs: AUDIT_LOGS,
} as const;

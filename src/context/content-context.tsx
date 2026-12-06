"use client";

import * as React from "react";
import { slugifyValue } from "@/context/catalog-context";
import {
  BANNERS,
  CMS_PAGES,
  FAQ_ITEMS,
  PRODUCT_QUESTIONS,
  USERS,
} from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import { useReviews } from "@/hooks/use-reviews";
import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  getErrorMessage,
  IS_API_MODE,
} from "@/lib/api-client";
import type {
  Banner,
  CmsPage,
  FaqItem,
  ProductQuestion,
  ProductQuestionAnswer,
  Review,
  ReviewStatus,
  UserProfile,
} from "@/types/commerce";

const CONTENT_STORAGE_KEY = "shopmate_content_v1";
const CUSTOMER_OVERRIDES_KEY = "shopmate_customer_overrides_v1";

interface StoredContentState {
  customers: UserProfile[];
  questions: ProductQuestion[];
  cmsPages: CmsPage[];
  banners: Banner[];
  faqs: FaqItem[];
}

const SEEDED_CUSTOMERS: UserProfile[] = USERS.filter(
  (u) => u.userType === "customer"
);

const SEEDED_CONTENT_STATE: StoredContentState = {
  customers: SEEDED_CUSTOMERS,
  questions: [...PRODUCT_QUESTIONS],
  cmsPages: [...CMS_PAGES],
  banners: [...BANNERS].sort((a, b) => a.sortOrder - b.sortOrder),
  faqs: [...FAQ_ITEMS].sort((a, b) => a.sortOrder - b.sortOrder),
};

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedState: StoredContentState = SEEDED_CONTENT_STATE;

function emitContentChange() {
  for (const listener of listeners) {
    listener();
  }
}

function readContentSnapshot(): StoredContentState {
  if (typeof window === "undefined") {
    return SEEDED_CONTENT_STATE;
  }
  try {
    const raw = window.localStorage.getItem(CONTENT_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedState;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedState = SEEDED_CONTENT_STATE;
      return cachedState;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      cachedRaw = raw;
      cachedState = SEEDED_CONTENT_STATE;
      return cachedState;
    }
    const obj = parsed as Partial<StoredContentState>;
    const nextState: StoredContentState = {
      customers: Array.isArray(obj.customers)
        ? obj.customers
        : SEEDED_CONTENT_STATE.customers,
      questions: Array.isArray(obj.questions)
        ? obj.questions
        : SEEDED_CONTENT_STATE.questions,
      cmsPages: Array.isArray(obj.cmsPages)
        ? obj.cmsPages
        : SEEDED_CONTENT_STATE.cmsPages,
      banners: Array.isArray(obj.banners)
        ? obj.banners
        : SEEDED_CONTENT_STATE.banners,
      faqs: Array.isArray(obj.faqs) ? obj.faqs : SEEDED_CONTENT_STATE.faqs,
    };
    cachedRaw = raw;
    cachedState = nextState;
    return cachedState;
  } catch {
    cachedRaw = null;
    cachedState = SEEDED_CONTENT_STATE;
    return SEEDED_CONTENT_STATE;
  }
}

function writeContentSnapshot(nextState: StoredContentState) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const serialized = JSON.stringify(nextState);
    cachedRaw = serialized;
    cachedState = nextState;
    window.localStorage.setItem(CONTENT_STORAGE_KEY, serialized);
    emitContentChange();
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function subscribeToContent(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CONTENT_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerContentSnapshot(): StoredContentState {
  return SEEDED_CONTENT_STATE;
}

function syncCustomerOverrideStatus(
  email: string,
  status: "active" | "suspended" | "locked"
) {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(CUSTOMER_OVERRIDES_KEY);
    const parsed: Record<string, { status?: string }> = raw
      ? JSON.parse(raw)
      : {};
    const key = email.toLowerCase();
    parsed[key] = { ...(parsed[key] ?? {}), status };
    window.localStorage.setItem(CUSTOMER_OVERRIDES_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore cleanly
  }
}

export interface CmsPageInput {
  title: string;
  slug: string;
  summary: string;
  body: string;
  isPublished: boolean;
}

export interface BannerInput {
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaHref: string;
  imageUrl: string;
  placement: Banner["placement"];
  isActive: boolean;
}

export interface FaqInput {
  category: string;
  question: string;
  answer: string;
  isPublished: boolean;
}

export type ContentResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export type ContentActionResult =
  | { ok: true }
  | { ok: false; error: string };

export interface ContentContextValue {
  customers: UserProfile[];
  reviews: Review[];
  questions: ProductQuestion[];
  cmsPages: CmsPage[];
  banners: Banner[];
  faqs: FaqItem[];
  updateCustomerStatus: (
    customerId: string,
    status: "active" | "suspended" | "locked",
    reason?: string
  ) => Promise<ContentResult<UserProfile>>;
  moderateReview: (
    reviewId: string,
    status: ReviewStatus
  ) => Promise<ContentResult<Review>>;
  answerQuestion: (
    questionId: string,
    input: { authorName: string; body: string }
  ) => Promise<ContentResult<ProductQuestion>>;
  deleteQuestion: (questionId: string) => Promise<ContentActionResult>;
  createCmsPage: (input: CmsPageInput) => Promise<ContentResult<CmsPage>>;
  updateCmsPage: (
    id: string,
    input: CmsPageInput
  ) => Promise<ContentResult<CmsPage>>;
  deleteCmsPage: (id: string) => Promise<ContentActionResult>;
  createBanner: (input: BannerInput) => Promise<ContentResult<Banner>>;
  updateBanner: (
    id: string,
    input: BannerInput
  ) => Promise<ContentResult<Banner>>;
  toggleBannerActive: (id: string) => Promise<ContentResult<Banner>>;
  deleteBanner: (id: string) => Promise<ContentActionResult>;
  createFaq: (input: FaqInput) => Promise<ContentResult<FaqItem>>;
  updateFaq: (id: string, input: FaqInput) => Promise<ContentResult<FaqItem>>;
  deleteFaq: (id: string) => Promise<ContentActionResult>;
  reloadContent: () => Promise<void>;
}

const ContentContext = React.createContext<ContentContextValue | null>(null);

interface BackendCustomerSummary {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  status: UserProfile["status"];
  statusReason?: string | null;
  createdAt: string;
  lastLoginAt?: string | null;
}

function mapCustomerToProfile(raw: BackendCustomerSummary): UserProfile {
  return {
    id: raw.id,
    email: raw.email,
    fullName: raw.fullName,
    phone: raw.phone ?? undefined,
    userType: "customer",
    status: raw.status,
    statusReason: raw.statusReason ?? undefined,
    mfaEnabled: false,
    createdAt: raw.createdAt,
    lastLoginAt: raw.lastLoginAt ?? undefined,
  };
}

export function ContentProvider({ children }: { children: React.ReactNode }) {
  const { reviews, moderateReview: moderateReviewInStore } = useReviews();
  const storedState = React.useSyncExternalStore(
    subscribeToContent,
    readContentSnapshot,
    getServerContentSnapshot
  );

  const [apiState, setApiState] = React.useState<{
    customers: UserProfile[];
    reviews: Review[];
    questions: ProductQuestion[];
    cmsPages: CmsPage[];
    banners: Banner[];
    faqs: FaqItem[];
  }>({
    customers: [],
    reviews: [],
    questions: [],
    cmsPages: [],
    banners: [],
    faqs: [],
  });

  const reloadContent = React.useCallback(async () => {
    if (!IS_API_MODE) return;
    const isAdminRoute =
      typeof window !== "undefined" &&
      window.location.pathname.startsWith("/admin");

    if (isAdminRoute) {
      const [custRes, revRes, qRes, pagesRes, banRes, faqRes] =
        await Promise.allSettled([
          apiGet<BackendCustomerSummary[]>("/v1/admin/customers", {
            realm: "admin",
          }),
          apiGet<Review[]>("/v1/admin/reviews", { realm: "admin" }),
          apiGet<ProductQuestion[]>("/v1/admin/questions", { realm: "admin" }),
          apiGet<CmsPage[]>("/v1/admin/cms/pages", { realm: "admin" }),
          apiGet<Banner[]>("/v1/admin/cms/banners", { realm: "admin" }),
          apiGet<FaqItem[]>("/v1/admin/cms/faqs", { realm: "admin" }),
        ]);

      setApiState((prev) => ({
        customers:
          custRes.status === "fulfilled"
            ? custRes.value.map(mapCustomerToProfile)
            : prev.customers,
        reviews: revRes.status === "fulfilled" ? revRes.value : prev.reviews,
        questions: qRes.status === "fulfilled" ? qRes.value : prev.questions,
        cmsPages:
          pagesRes.status === "fulfilled" ? pagesRes.value : prev.cmsPages,
        banners: banRes.status === "fulfilled" ? banRes.value : prev.banners,
        faqs: faqRes.status === "fulfilled" ? faqRes.value : prev.faqs,
      }));
      return;
    }

    const [banRes, faqRes] = await Promise.allSettled([
      apiGet<Banner[]>("/v1/store/cms/banners", { realm: "customer" }),
      apiGet<FaqItem[]>("/v1/store/cms/faqs", { realm: "customer" }),
    ]);
    setApiState((prev) => ({
      ...prev,
      banners: banRes.status === "fulfilled" ? banRes.value : prev.banners,
      faqs: faqRes.status === "fulfilled" ? faqRes.value : prev.faqs,
    }));
  }, []);

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    const timer = window.setTimeout(() => {
      void reloadContent();
    }, 0);
    const handleAuthChanged = () => {
      void reloadContent();
    };
    window.addEventListener("shopmate:auth-changed", handleAuthChanged);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("shopmate:auth-changed", handleAuthChanged);
    };
  }, [reloadContent]);

  const updateCustomerStatus = React.useCallback(
    async (
      customerId: string,
      status: "active" | "suspended" | "locked",
      reason?: string
    ): Promise<ContentResult<UserProfile>> => {
      if (IS_API_MODE) {
        try {
          const updatedRaw = await apiPatch<BackendCustomerSummary>(
            `/v1/admin/customers/${encodeURIComponent(customerId)}/status`,
            { status: status === "locked" ? "suspended" : status, reason: reason?.trim() || null },
            { realm: "admin" }
          );
          const updated = mapCustomerToProfile(updatedRaw);
          setApiState((prev) => ({
            ...prev,
            customers: prev.customers.map((c) =>
              c.id === customerId ? updated : c
            ),
          }));
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update customer status."),
          };
        }
      }

      const current = readContentSnapshot();
      const target = current.customers.find((c) => c.id === customerId);
      if (!target) {
        return { ok: false, error: "Customer profile not found." };
      }

      const updated: UserProfile = {
        ...target,
        status,
        statusReason: reason?.trim() || undefined,
      };

      syncCustomerOverrideStatus(target.email, status);

      writeContentSnapshot({
        ...current,
        customers: current.customers.map((c) =>
          c.id === customerId ? updated : c
        ),
      });

      return { ok: true, data: updated };
    },
    []
  );

  const moderateReview = React.useCallback(
    async (
      reviewId: string,
      status: ReviewStatus
    ): Promise<ContentResult<Review>> => {
      if (IS_API_MODE) {
        try {
          const updated = await apiPatch<Review>(
            `/v1/admin/reviews/${encodeURIComponent(reviewId)}`,
            { status },
            { realm: "admin" }
          );
          setApiState((prev) => ({
            ...prev,
            reviews: prev.reviews.map((r) => (r.id === reviewId ? updated : r)),
          }));
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to moderate review."),
          };
        }
      }
      const res = moderateReviewInStore(reviewId, status);
      if (!res.ok) {
        return { ok: false, error: res.error };
      }
      return { ok: true, data: res.review };
    },
    [moderateReviewInStore]
  );

  const answerQuestion = React.useCallback(
    async (
      questionId: string,
      input: { authorName: string; body: string }
    ): Promise<ContentResult<ProductQuestion>> => {
      const cleanBody = input.body.trim();
      if (!cleanBody) {
        return { ok: false, error: "Answer text cannot be empty." };
      }

      if (IS_API_MODE) {
        try {
          const updated = await apiPost<ProductQuestion>(
            `/v1/admin/questions/${encodeURIComponent(questionId)}/answer`,
            { body: cleanBody },
            { realm: "admin" }
          );
          setApiState((prev) => ({
            ...prev,
            questions: prev.questions.map((q) =>
              q.id === questionId ? updated : q
            ),
          }));
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to post answer."),
          };
        }
      }

      const current = readContentSnapshot();
      const target = current.questions.find((q) => q.id === questionId);
      if (!target) {
        return { ok: false, error: "Question not found." };
      }

      const newAnswer: ProductQuestionAnswer = {
        id: `pqa-${Date.now()}`,
        authorName: input.authorName.trim() || "ShopMate Staff",
        authorRole: "staff",
        body: cleanBody,
        createdAt: new Date().toISOString(),
      };

      const updated: ProductQuestion = {
        ...target,
        answers: [...target.answers, newAnswer],
      };

      writeContentSnapshot({
        ...current,
        questions: current.questions.map((q) =>
          q.id === questionId ? updated : q
        ),
      });

      return { ok: true, data: updated };
    },
    []
  );

  const deleteQuestion = React.useCallback(
    async (questionId: string): Promise<ContentActionResult> => {
      if (IS_API_MODE) {
        try {
          await apiDelete(`/v1/admin/questions/${encodeURIComponent(questionId)}`, {
            realm: "admin",
          });
          setApiState((prev) => ({
            ...prev,
            questions: prev.questions.filter((q) => q.id !== questionId),
          }));
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to delete question."),
          };
        }
      }

      const current = readContentSnapshot();
      writeContentSnapshot({
        ...current,
        questions: current.questions.filter((q) => q.id !== questionId),
      });
      return { ok: true };
    },
    []
  );

  const createCmsPage = React.useCallback(
    async (input: CmsPageInput): Promise<ContentResult<CmsPage>> => {
      const title = input.title.trim();
      const slug = slugifyValue(input.slug || title);
      if (!title || !slug) {
        return { ok: false, error: "Page title and slug are required." };
      }

      if (IS_API_MODE) {
        try {
          const created = await apiPost<CmsPage>(
            "/v1/admin/cms/pages",
            {
              slug,
              title,
              summary: input.summary.trim(),
              body: input.body.trim(),
              isPublished: input.isPublished,
            },
            { realm: "admin" }
          );
          setApiState((prev) => ({
            ...prev,
            cmsPages: [created, ...prev.cmsPages],
          }));
          return { ok: true, data: created };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to create CMS page."),
          };
        }
      }

      const current = readContentSnapshot();
      if (
        current.cmsPages.some(
          (p) => p.slug.toLowerCase() === slug.toLowerCase()
        )
      ) {
        return { ok: false, error: `CMS slug "${slug}" already exists.` };
      }

      const nextPage: CmsPage = {
        id: `cms-${slug}-${Date.now().toString(36)}`,
        slug,
        title,
        summary: input.summary.trim(),
        body: input.body.trim(),
        isPublished: input.isPublished,
        updatedAt: new Date().toISOString(),
      };

      writeContentSnapshot({
        ...current,
        cmsPages: [nextPage, ...current.cmsPages],
      });

      return { ok: true, data: nextPage };
    },
    []
  );

  const updateCmsPage = React.useCallback(
    async (
      id: string,
      input: CmsPageInput
    ): Promise<ContentResult<CmsPage>> => {
      const title = input.title.trim();
      const slug = slugifyValue(input.slug || title);
      if (!title || !slug) {
        return { ok: false, error: "Page title and slug are required." };
      }

      if (IS_API_MODE) {
        try {
          const updated = await apiPatch<CmsPage>(
            `/v1/admin/cms/pages/${encodeURIComponent(id)}`,
            {
              slug,
              title,
              summary: input.summary.trim(),
              body: input.body.trim(),
              isPublished: input.isPublished,
            },
            { realm: "admin" }
          );
          setApiState((prev) => ({
            ...prev,
            cmsPages: prev.cmsPages.map((p) => (p.id === id ? updated : p)),
          }));
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update CMS page."),
          };
        }
      }

      const current = readContentSnapshot();
      const target = current.cmsPages.find((p) => p.id === id);
      if (!target) {
        return { ok: false, error: "CMS page not found." };
      }
      if (
        current.cmsPages.some(
          (p) => p.id !== id && p.slug.toLowerCase() === slug.toLowerCase()
        )
      ) {
        return { ok: false, error: `CMS slug "${slug}" is already used.` };
      }

      const updated: CmsPage = {
        ...target,
        slug,
        title,
        summary: input.summary.trim(),
        body: input.body.trim(),
        isPublished: input.isPublished,
        updatedAt: new Date().toISOString(),
      };

      writeContentSnapshot({
        ...current,
        cmsPages: current.cmsPages.map((p) => (p.id === id ? updated : p)),
      });

      return { ok: true, data: updated };
    },
    []
  );

  const deleteCmsPage = React.useCallback(
    async (id: string): Promise<ContentActionResult> => {
      if (IS_API_MODE) {
        try {
          await apiDelete(`/v1/admin/cms/pages/${encodeURIComponent(id)}`, {
            realm: "admin",
          });
          setApiState((prev) => ({
            ...prev,
            cmsPages: prev.cmsPages.filter((p) => p.id !== id),
          }));
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to delete CMS page."),
          };
        }
      }
      const current = readContentSnapshot();
      writeContentSnapshot({
        ...current,
        cmsPages: current.cmsPages.filter((p) => p.id !== id),
      });
      return { ok: true };
    },
    []
  );

  const createBanner = React.useCallback(
    async (input: BannerInput): Promise<ContentResult<Banner>> => {
      if (!input.title.trim() || !input.ctaHref.trim()) {
        return { ok: false, error: "Banner title and target URL are required." };
      }

      if (IS_API_MODE) {
        try {
          const created = await apiPost<Banner>(
            "/v1/admin/cms/banners",
            {
              title: input.title.trim(),
              subtitle: input.subtitle.trim(),
              ctaLabel: input.ctaLabel.trim() || "Learn More",
              ctaHref: input.ctaHref.trim(),
              imageUrl:
                input.imageUrl.trim() ||
                "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80",
              placement: input.placement,
              isActive: input.isActive,
              sortOrder: apiState.banners.length + 1,
            },
            { realm: "admin" }
          );
          setApiState((prev) => ({
            ...prev,
            banners: [...prev.banners, created],
          }));
          return { ok: true, data: created };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to create banner."),
          };
        }
      }

      const current = readContentSnapshot();
      const nextBanner: Banner = {
        id: `ban-${Date.now().toString(36)}`,
        title: input.title.trim(),
        subtitle: input.subtitle.trim(),
        ctaLabel: input.ctaLabel.trim() || "Learn More",
        ctaHref: input.ctaHref.trim(),
        imageUrl:
          input.imageUrl.trim() ||
          "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80",
        placement: input.placement,
        isActive: input.isActive,
        sortOrder: current.banners.length + 1,
      };

      writeContentSnapshot({
        ...current,
        banners: [...current.banners, nextBanner],
      });

      return { ok: true, data: nextBanner };
    },
    [apiState.banners.length]
  );

  const updateBanner = React.useCallback(
    async (id: string, input: BannerInput): Promise<ContentResult<Banner>> => {
      if (!input.title.trim() || !input.ctaHref.trim()) {
        return { ok: false, error: "Banner title and target URL are required." };
      }

      if (IS_API_MODE) {
        try {
          const updated = await apiPatch<Banner>(
            `/v1/admin/cms/banners/${encodeURIComponent(id)}`,
            {
              title: input.title.trim(),
              subtitle: input.subtitle.trim(),
              ctaLabel: input.ctaLabel.trim() || "Learn More",
              ctaHref: input.ctaHref.trim(),
              imageUrl: input.imageUrl.trim() || undefined,
              placement: input.placement,
              isActive: input.isActive,
            },
            { realm: "admin" }
          );
          setApiState((prev) => ({
            ...prev,
            banners: prev.banners.map((b) => (b.id === id ? updated : b)),
          }));
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update banner."),
          };
        }
      }

      const current = readContentSnapshot();
      const target = current.banners.find((b) => b.id === id);
      if (!target) {
        return { ok: false, error: "Banner not found." };
      }

      const updated: Banner = {
        ...target,
        title: input.title.trim(),
        subtitle: input.subtitle.trim(),
        ctaLabel: input.ctaLabel.trim() || "Learn More",
        ctaHref: input.ctaHref.trim(),
        imageUrl: input.imageUrl.trim() || target.imageUrl,
        placement: input.placement,
        isActive: input.isActive,
      };

      writeContentSnapshot({
        ...current,
        banners: current.banners.map((b) => (b.id === id ? updated : b)),
      });

      return { ok: true, data: updated };
    },
    []
  );

  const toggleBannerActive = React.useCallback(
    async (id: string): Promise<ContentResult<Banner>> => {
      if (IS_API_MODE) {
        const target = apiState.banners.find((b) => b.id === id);
        if (!target) return { ok: false, error: "Banner not found." };
        try {
          const updated = await apiPatch<Banner>(
            `/v1/admin/cms/banners/${encodeURIComponent(id)}`,
            { isActive: !target.isActive },
            { realm: "admin" }
          );
          setApiState((prev) => ({
            ...prev,
            banners: prev.banners.map((b) => (b.id === id ? updated : b)),
          }));
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update banner state."),
          };
        }
      }

      const current = readContentSnapshot();
      const target = current.banners.find((b) => b.id === id);
      if (!target) {
        return { ok: false, error: "Banner not found." };
      }
      const updated: Banner = { ...target, isActive: !target.isActive };
      writeContentSnapshot({
        ...current,
        banners: current.banners.map((b) => (b.id === id ? updated : b)),
      });
      return { ok: true, data: updated };
    },
    [apiState.banners]
  );

  const deleteBanner = React.useCallback(
    async (id: string): Promise<ContentActionResult> => {
      if (IS_API_MODE) {
        try {
          await apiDelete(`/v1/admin/cms/banners/${encodeURIComponent(id)}`, {
            realm: "admin",
          });
          setApiState((prev) => ({
            ...prev,
            banners: prev.banners.filter((b) => b.id !== id),
          }));
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to delete banner."),
          };
        }
      }
      const current = readContentSnapshot();
      writeContentSnapshot({
        ...current,
        banners: current.banners.filter((b) => b.id !== id),
      });
      return { ok: true };
    },
    []
  );

  const createFaq = React.useCallback(
    async (input: FaqInput): Promise<ContentResult<FaqItem>> => {
      if (!input.question.trim() || !input.answer.trim()) {
        return { ok: false, error: "Question and answer are required." };
      }

      if (IS_API_MODE) {
        try {
          const created = await apiPost<FaqItem>(
            "/v1/admin/cms/faqs",
            {
              category: input.category.trim() || "General",
              question: input.question.trim(),
              answer: input.answer.trim(),
              sortOrder: apiState.faqs.length + 1,
              isPublished: input.isPublished,
            },
            { realm: "admin" }
          );
          setApiState((prev) => ({
            ...prev,
            faqs: [...prev.faqs, created],
          }));
          return { ok: true, data: created };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to create FAQ entry."),
          };
        }
      }

      const current = readContentSnapshot();
      const nextFaq: FaqItem = {
        id: `faq-${Date.now().toString(36)}`,
        category: input.category.trim() || "General",
        question: input.question.trim(),
        answer: input.answer.trim(),
        sortOrder: current.faqs.length + 1,
        isPublished: input.isPublished,
      };

      writeContentSnapshot({
        ...current,
        faqs: [...current.faqs, nextFaq],
      });

      return { ok: true, data: nextFaq };
    },
    [apiState.faqs.length]
  );

  const updateFaq = React.useCallback(
    async (id: string, input: FaqInput): Promise<ContentResult<FaqItem>> => {
      if (!input.question.trim() || !input.answer.trim()) {
        return { ok: false, error: "Question and answer are required." };
      }

      if (IS_API_MODE) {
        try {
          const updated = await apiPatch<FaqItem>(
            `/v1/admin/cms/faqs/${encodeURIComponent(id)}`,
            {
              category: input.category.trim() || undefined,
              question: input.question.trim(),
              answer: input.answer.trim(),
              isPublished: input.isPublished,
            },
            { realm: "admin" }
          );
          setApiState((prev) => ({
            ...prev,
            faqs: prev.faqs.map((f) => (f.id === id ? updated : f)),
          }));
          return { ok: true, data: updated };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to update FAQ entry."),
          };
        }
      }

      const current = readContentSnapshot();
      const target = current.faqs.find((f) => f.id === id);
      if (!target) {
        return { ok: false, error: "FAQ item not found." };
      }

      const updated: FaqItem = {
        ...target,
        category: input.category.trim() || target.category,
        question: input.question.trim(),
        answer: input.answer.trim(),
        isPublished: input.isPublished,
      };

      writeContentSnapshot({
        ...current,
        faqs: current.faqs.map((f) => (f.id === id ? updated : f)),
      });

      return { ok: true, data: updated };
    },
    []
  );

  const deleteFaq = React.useCallback(
    async (id: string): Promise<ContentActionResult> => {
      if (IS_API_MODE) {
        try {
          await apiDelete(`/v1/admin/cms/faqs/${encodeURIComponent(id)}`, {
            realm: "admin",
          });
          setApiState((prev) => ({
            ...prev,
            faqs: prev.faqs.filter((f) => f.id !== id),
          }));
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to delete FAQ entry."),
          };
        }
      }
      const current = readContentSnapshot();
      writeContentSnapshot({
        ...current,
        faqs: current.faqs.filter((f) => f.id !== id),
      });
      return { ok: true };
    },
    []
  );

  const value = React.useMemo<ContentContextValue>(
    () => ({
      customers: IS_API_MODE ? apiState.customers : storedState.customers,
      reviews: IS_API_MODE ? apiState.reviews : reviews,
      questions: IS_API_MODE ? apiState.questions : storedState.questions,
      cmsPages: IS_API_MODE ? apiState.cmsPages : storedState.cmsPages,
      banners: IS_API_MODE ? apiState.banners : storedState.banners,
      faqs: IS_API_MODE ? apiState.faqs : storedState.faqs,
      updateCustomerStatus,
      moderateReview,
      answerQuestion,
      deleteQuestion,
      createCmsPage,
      updateCmsPage,
      deleteCmsPage,
      createBanner,
      updateBanner,
      toggleBannerActive,
      deleteBanner,
      createFaq,
      updateFaq,
      deleteFaq,
      reloadContent,
    }),
    [
      apiState,
      storedState,
      reviews,
      updateCustomerStatus,
      moderateReview,
      answerQuestion,
      deleteQuestion,
      createCmsPage,
      updateCmsPage,
      deleteCmsPage,
      createBanner,
      updateBanner,
      toggleBannerActive,
      deleteBanner,
      createFaq,
      updateFaq,
      deleteFaq,
      reloadContent,
    ]
  );

  return (
    <ContentContext.Provider value={value}>{children}</ContentContext.Provider>
  );
}

export function useContent(): ContentContextValue {
  const ctx = React.useContext(ContentContext);
  if (!ctx) {
    throw new Error("useContent must be used within a ContentProvider");
  }
  const isHydrated = useIsHydrated();

  return React.useMemo<ContentContextValue>(() => {
    if (isHydrated) {
      return ctx;
    }
    if (IS_API_MODE) {
      return {
        ...ctx,
        customers: [],
        reviews: [],
        questions: [],
        cmsPages: [],
        banners: [],
        faqs: [],
      };
    }
    return {
      ...ctx,
      customers: SEEDED_CONTENT_STATE.customers,
      questions: SEEDED_CONTENT_STATE.questions,
      cmsPages: SEEDED_CONTENT_STATE.cmsPages,
      banners: SEEDED_CONTENT_STATE.banners,
      faqs: SEEDED_CONTENT_STATE.faqs,
    };
  }, [ctx, isHydrated]);
}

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
  ) => ContentResult<UserProfile>;
  moderateReview: (
    reviewId: string,
    status: ReviewStatus
  ) => ContentResult<Review>;
  answerQuestion: (
    questionId: string,
    input: { authorName: string; body: string }
  ) => ContentResult<ProductQuestion>;
  deleteQuestion: (questionId: string) => ContentActionResult;
  createCmsPage: (input: CmsPageInput) => ContentResult<CmsPage>;
  updateCmsPage: (id: string, input: CmsPageInput) => ContentResult<CmsPage>;
  deleteCmsPage: (id: string) => ContentActionResult;
  createBanner: (input: BannerInput) => ContentResult<Banner>;
  updateBanner: (id: string, input: BannerInput) => ContentResult<Banner>;
  toggleBannerActive: (id: string) => ContentResult<Banner>;
  deleteBanner: (id: string) => ContentActionResult;
  createFaq: (input: FaqInput) => ContentResult<FaqItem>;
  updateFaq: (id: string, input: FaqInput) => ContentResult<FaqItem>;
  deleteFaq: (id: string) => ContentActionResult;
}

const ContentContext = React.createContext<ContentContextValue | null>(null);

export function ContentProvider({ children }: { children: React.ReactNode }) {
  const { reviews, moderateReview: moderateReviewInStore } = useReviews();
  const storedState = React.useSyncExternalStore(
    subscribeToContent,
    readContentSnapshot,
    getServerContentSnapshot
  );

  const updateCustomerStatus = React.useCallback(
    (
      customerId: string,
      status: "active" | "suspended" | "locked",
      reason?: string
    ): ContentResult<UserProfile> => {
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
    (reviewId: string, status: ReviewStatus): ContentResult<Review> => {
      const res = moderateReviewInStore(reviewId, status);
      if (!res.ok) {
        return { ok: false, error: res.error };
      }
      return { ok: true, data: res.review };
    },
    [moderateReviewInStore]
  );

  const answerQuestion = React.useCallback(
    (
      questionId: string,
      input: { authorName: string; body: string }
    ): ContentResult<ProductQuestion> => {
      const cleanBody = input.body.trim();
      if (!cleanBody) {
        return { ok: false, error: "Answer text cannot be empty." };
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
    (questionId: string): ContentActionResult => {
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
    (input: CmsPageInput): ContentResult<CmsPage> => {
      const title = input.title.trim();
      const slug = slugifyValue(input.slug || title);
      if (!title || !slug) {
        return { ok: false, error: "Page title and slug are required." };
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
    (id: string, input: CmsPageInput): ContentResult<CmsPage> => {
      const title = input.title.trim();
      const slug = slugifyValue(input.slug || title);
      if (!title || !slug) {
        return { ok: false, error: "Page title and slug are required." };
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

  const deleteCmsPage = React.useCallback((id: string): ContentActionResult => {
    const current = readContentSnapshot();
    writeContentSnapshot({
      ...current,
      cmsPages: current.cmsPages.filter((p) => p.id !== id),
    });
    return { ok: true };
  }, []);

  const createBanner = React.useCallback(
    (input: BannerInput): ContentResult<Banner> => {
      if (!input.title.trim() || !input.ctaHref.trim()) {
        return { ok: false, error: "Banner title and target URL are required." };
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
    []
  );

  const updateBanner = React.useCallback(
    (id: string, input: BannerInput): ContentResult<Banner> => {
      if (!input.title.trim() || !input.ctaHref.trim()) {
        return { ok: false, error: "Banner title and target URL are required." };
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
    (id: string): ContentResult<Banner> => {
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
    []
  );

  const deleteBanner = React.useCallback((id: string): ContentActionResult => {
    const current = readContentSnapshot();
    writeContentSnapshot({
      ...current,
      banners: current.banners.filter((b) => b.id !== id),
    });
    return { ok: true };
  }, []);

  const createFaq = React.useCallback(
    (input: FaqInput): ContentResult<FaqItem> => {
      if (!input.question.trim() || !input.answer.trim()) {
        return { ok: false, error: "Question and answer are required." };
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
    []
  );

  const updateFaq = React.useCallback(
    (id: string, input: FaqInput): ContentResult<FaqItem> => {
      if (!input.question.trim() || !input.answer.trim()) {
        return { ok: false, error: "Question and answer are required." };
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

  const deleteFaq = React.useCallback((id: string): ContentActionResult => {
    const current = readContentSnapshot();
    writeContentSnapshot({
      ...current,
      faqs: current.faqs.filter((f) => f.id !== id),
    });
    return { ok: true };
  }, []);

  const value = React.useMemo<ContentContextValue>(
    () => ({
      customers: storedState.customers,
      reviews,
      questions: storedState.questions,
      cmsPages: storedState.cmsPages,
      banners: storedState.banners,
      faqs: storedState.faqs,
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
    }),
    [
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

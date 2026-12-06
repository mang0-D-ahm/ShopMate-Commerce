"use client";

import * as React from "react";
import { useAuth } from "@/context/auth-context";
import { REVIEWS } from "@/data/mock-db";
import { useIsHydrated } from "@/hooks/use-hydrated";
import {
  apiGet,
  apiPost,
  getErrorMessage,
  IS_API_MODE,
} from "@/lib/api-client";
import type { Review, ReviewStatus } from "@/types/commerce";

const REVIEWS_STORAGE_KEY = "shopmate_reviews_v1";

interface StoredReviewsState {
  upserts: Review[];
  deletedIds: string[];
}

const EMPTY_STORED_STATE: StoredReviewsState = {
  upserts: [],
  deletedIds: [],
};

const SEEDED_REVIEWS_SORTED: Review[] = [...REVIEWS].sort((a, b) =>
  b.createdAt.localeCompare(a.createdAt)
);

type Listener = () => void;
const listeners = new Set<Listener>();

let cachedRaw: string | null = null;
let cachedState: StoredReviewsState = EMPTY_STORED_STATE;

function emitReviewsChange() {
  for (const listener of listeners) {
    listener();
  }
}

function isValidReview(entry: unknown): entry is Review {
  if (!entry || typeof entry !== "object") return false;
  const candidate = entry as Review;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.productId === "string" &&
    typeof candidate.customerId === "string" &&
    typeof candidate.title === "string" &&
    typeof candidate.rating === "number"
  );
}

function readReviewsStoreSnapshot(): StoredReviewsState {
  if (typeof window === "undefined") {
    return EMPTY_STORED_STATE;
  }
  try {
    const raw = window.localStorage.getItem(REVIEWS_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedState;
    }
    if (!raw) {
      cachedRaw = raw;
      cachedState = EMPTY_STORED_STATE;
      return cachedState;
    }
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = parsed as Partial<StoredReviewsState>;
      const upserts = Array.isArray(obj.upserts)
        ? obj.upserts.filter(isValidReview)
        : [];
      const deletedIds = Array.isArray(obj.deletedIds)
        ? obj.deletedIds.filter((id): id is string => typeof id === "string")
        : [];
      cachedRaw = raw;
      cachedState = { upserts, deletedIds };
      return cachedState;
    }
    cachedRaw = raw;
    cachedState = EMPTY_STORED_STATE;
    return cachedState;
  } catch {
    cachedRaw = null;
    cachedState = EMPTY_STORED_STATE;
    return EMPTY_STORED_STATE;
  }
}

function writeReviewsStoreSnapshot(nextState: StoredReviewsState) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const serialized = JSON.stringify(nextState);
    cachedRaw = serialized;
    cachedState = nextState;
    window.localStorage.setItem(REVIEWS_STORAGE_KEY, serialized);
    emitReviewsChange();
  } catch {
    // Ignore storage errors cleanly
  }
}

function subscribeToReviews(listener: Listener): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === REVIEWS_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function getServerReviewsSnapshot(): StoredReviewsState {
  return EMPTY_STORED_STATE;
}

function mergeReviews(state: StoredReviewsState): Review[] {
  const deletedSet = new Set(state.deletedIds);
  const byId = new Map<string, Review>();
  for (const seeded of REVIEWS) {
    if (!deletedSet.has(seeded.id)) {
      byId.set(seeded.id, seeded);
    }
  }
  for (const local of state.upserts) {
    if (!deletedSet.has(local.id)) {
      byId.set(local.id, local);
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

export interface AddReviewInput {
  productId: string;
  rating: number;
  title: string;
  body: string;
  verifiedPurchase?: boolean;
  customerId?: string;
  authorName?: string;
}

export interface UpdateReviewInput {
  rating: number;
  title: string;
  body: string;
}

export type ReviewActionResult =
  | { ok: true; review: Review }
  | { ok: false; error: string };

const EMPTY_API_REVIEWS: Review[] = [];
let apiReviews: Review[] = EMPTY_API_REVIEWS;
const apiReviewsListeners = new Set<() => void>();

function emitApiReviews() {
  for (const l of apiReviewsListeners) l();
}

function subscribeApiReviews(listener: () => void): () => void {
  apiReviewsListeners.add(listener);
  return () => {
    apiReviewsListeners.delete(listener);
  };
}

function getApiReviewsSnapshot(): Review[] {
  return apiReviews;
}

function getServerApiReviewsSnapshot(): Review[] {
  return EMPTY_API_REVIEWS;
}

async function fetchApiReviews() {
  if (!IS_API_MODE || typeof window === "undefined") return;
  try {
    const res = await apiGet<Review[]>("/v1/account/reviews", {
      realm: "customer",
    });
    apiReviews = res;
    emitApiReviews();
  } catch {
    apiReviews = EMPTY_API_REVIEWS;
    emitApiReviews();
  }
}

export function useReviews() {
  const { currentUser } = useAuth();
  const isHydrated = useIsHydrated();

  const storedState = React.useSyncExternalStore(
    subscribeToReviews,
    readReviewsStoreSnapshot,
    getServerReviewsSnapshot
  );
  const liveReviews = React.useSyncExternalStore(
    subscribeApiReviews,
    getApiReviewsSnapshot,
    getServerApiReviewsSnapshot
  );

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    if (!currentUser || currentUser.userType !== "customer") {
      apiReviews = EMPTY_API_REVIEWS;
      emitApiReviews();
      return;
    }
    void fetchApiReviews();
  }, [currentUser]);

  const reviews = React.useMemo(
    () =>
      IS_API_MODE
        ? isHydrated
          ? liveReviews
          : EMPTY_API_REVIEWS
        : isHydrated
          ? mergeReviews(storedState)
          : SEEDED_REVIEWS_SORTED,
    [isHydrated, liveReviews, storedState]
  );

  const addReview = React.useCallback(
    async (input: AddReviewInput): Promise<ReviewActionResult> => {
      const title = input.title.trim();
      const body = input.body.trim();
      const rating = Math.min(5, Math.max(1, Math.round(input.rating)));
      if (!input.productId) {
        return { ok: false, error: "Please choose a product to review." };
      }
      if (!title) {
        return { ok: false, error: "Please enter a review headline." };
      }
      if (!body) {
        return { ok: false, error: "Please write your review." };
      }

      if (IS_API_MODE) {
        try {
          const created = await apiPost<Review>(
            "/v1/account/reviews",
            {
              productId: input.productId,
              rating,
              title,
              body,
            },
            { realm: "customer" }
          );
          await fetchApiReviews();
          return { ok: true, review: created };
        } catch (err) {
          return {
            ok: false,
            error: getErrorMessage(err, "Unable to submit review."),
          };
        }
      }

      const currentState = readReviewsStoreSnapshot();
      const newReview: Review = {
        id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId: input.productId,
        customerId: input.customerId ?? currentUser?.id ?? "cust-01",
        authorName: input.authorName ?? currentUser?.fullName ?? "ShopMate Customer",
        rating,
        title,
        body,
        verifiedPurchase: Boolean(input.verifiedPurchase),
        status: "pending",
        helpfulCount: 0,
        createdAt: new Date().toISOString(),
      };

      writeReviewsStoreSnapshot({
        upserts: [newReview, ...currentState.upserts],
        deletedIds: currentState.deletedIds,
      });

      return { ok: true, review: newReview };
    },
    [currentUser]
  );

  const updateReview = React.useCallback(
    (reviewId: string, input: UpdateReviewInput): ReviewActionResult => {
      const title = input.title.trim();
      const body = input.body.trim();
      const rating = Math.min(5, Math.max(1, Math.round(input.rating)));
      if (!title || !body) {
        return { ok: false, error: "Title and review body are required." };
      }

      const currentState = readReviewsStoreSnapshot();
      const merged = mergeReviews(currentState);
      const existing = merged.find((r) => r.id === reviewId);

      if (!existing) {
        return { ok: false, error: "Review not found." };
      }

      const updated: Review = {
        ...existing,
        rating,
        title,
        body,
        status: "pending",
      };

      const nextUpserts = [
        updated,
        ...currentState.upserts.filter((r) => r.id !== reviewId),
      ];

      writeReviewsStoreSnapshot({
        upserts: nextUpserts,
        deletedIds: currentState.deletedIds,
      });

      return { ok: true, review: updated };
    },
    []
  );

  const moderateReview = React.useCallback(
    (reviewId: string, status: ReviewStatus): ReviewActionResult => {
      const currentState = readReviewsStoreSnapshot();
      const merged = mergeReviews(currentState);
      const existing = merged.find((r) => r.id === reviewId);

      if (!existing) {
        return { ok: false, error: "Review not found." };
      }

      const updated: Review = {
        ...existing,
        status,
      };

      const nextUpserts = [
        updated,
        ...currentState.upserts.filter((r) => r.id !== reviewId),
      ];

      writeReviewsStoreSnapshot({
        upserts: nextUpserts,
        deletedIds: currentState.deletedIds,
      });

      return { ok: true, review: updated };
    },
    []
  );

  const deleteReview = React.useCallback((reviewId: string): boolean => {
    const currentState = readReviewsStoreSnapshot();
    const merged = mergeReviews(currentState);
    if (!merged.some((r) => r.id === reviewId)) {
      return false;
    }

    const nextUpserts = currentState.upserts.filter((r) => r.id !== reviewId);
    const isSeeded = REVIEWS.some((r) => r.id === reviewId);
    const nextDeletedIds =
      isSeeded && !currentState.deletedIds.includes(reviewId)
        ? [...currentState.deletedIds, reviewId]
        : currentState.deletedIds;

    writeReviewsStoreSnapshot({
      upserts: nextUpserts,
      deletedIds: nextDeletedIds,
    });

    return true;
  }, []);

  return {
    reviews,
    addReview,
    updateReview,
    moderateReview,
    deleteReview,
  };
}

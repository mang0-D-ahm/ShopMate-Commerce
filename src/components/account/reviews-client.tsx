"use client";

import { cn } from "cn";
import {
  CheckCircle2,
  Pencil,
  Plus,
  Star,
  ThumbsUp,
  Trash2,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/context/auth-context";
import { useOrders } from "@/context/orders-context";
import { PRODUCTS } from "@/data/mock-db";
import { useReviews } from "@/hooks/use-reviews";
import { formatDate } from "@/lib/format";
import type { Review } from "@/types/commerce";

type ReviewFilterTab = "all" | "approved" | "pending" | "rejected_flagged";

const FILTER_TABS: { key: ReviewFilterTab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "approved", label: "Approved" },
  { key: "pending", label: "Pending" },
  { key: "rejected_flagged", label: "Rejected / Flagged" },
];

export function ReviewsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="mt-2 h-4 w-72" />
        <div className="mt-5 flex gap-2">
          <Skeleton className="h-8 w-20 rounded-full" />
          <Skeleton className="h-8 w-24 rounded-full" />
          <Skeleton className="h-8 w-24 rounded-full" />
        </div>
      </div>
      <Skeleton className="h-44 w-full rounded-xl" />
      <Skeleton className="h-44 w-full rounded-xl" />
    </div>
  );
}

function StarRatingDisplay({ rating }: { rating: number }) {
  return (
    <div
      className="inline-flex items-center gap-0.5"
      aria-label={`${rating} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          className={cn(
            "size-4",
            value <= rating
              ? "fill-amber-400 text-amber-400"
              : "fill-zinc-100 text-zinc-300"
          )}
        />
      ))}
    </div>
  );
}

export function ReviewsClient() {
  const { currentUser } = useAuth();
  const { getCustomerOrders } = useOrders();
  const { reviews, addReview, updateReview, deleteReview } = useReviews();

  const [activeTab, setActiveTab] = React.useState<ReviewFilterTab>("all");
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingReview, setEditingReview] = React.useState<Review | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<Review | null>(null);

  const [productId, setProductId] = React.useState<string>("");
  const [rating, setRating] = React.useState<number>(5);
  const [title, setTitle] = React.useState<string>("");
  const [body, setBody] = React.useState<string>("");
  const [formError, setFormError] = React.useState<string>("");

  const productsById = React.useMemo(
    () => new Map(PRODUCTS.map((p) => [p.id, p])),
    []
  );

  const customerOrders = React.useMemo(
    () => (currentUser ? getCustomerOrders(currentUser.email) : []),
    [currentUser, getCustomerOrders]
  );

  const deliveredProductIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const order of customerOrders) {
      if (order.status === "delivered" || order.status === "completed") {
        for (const item of order.items) {
          ids.add(item.productId);
        }
      }
    }
    return ids;
  }, [customerOrders]);

  const { purchasedProducts, catalogProducts } = React.useMemo(() => {
    const activeCatalog = PRODUCTS.filter((p) => p.status === "active");
    return {
      purchasedProducts: activeCatalog.filter((p) =>
        deliveredProductIds.has(p.id)
      ),
      catalogProducts: activeCatalog.filter(
        (p) => !deliveredProductIds.has(p.id)
      ),
    };
  }, [deliveredProductIds]);

  const customerReviews = React.useMemo(() => {
    if (!currentUser) return [];
    return reviews.filter((r) => r.customerId === currentUser.id);
  }, [currentUser, reviews]);

  const filteredReviews = React.useMemo(() => {
    return customerReviews.filter((review) => {
      if (activeTab === "approved") return review.status === "approved";
      if (activeTab === "pending") return review.status === "pending";
      if (activeTab === "rejected_flagged") {
        return review.status === "rejected" || review.status === "flagged";
      }
      return true;
    });
  }, [customerReviews, activeTab]);

  if (!currentUser) return null;

  const openCreateDialog = () => {
    setEditingReview(null);
    const defaultProd =
      purchasedProducts[0]?.id ?? catalogProducts[0]?.id ?? PRODUCTS[0]?.id ?? "";
    setProductId(defaultProd);
    setRating(5);
    setTitle("");
    setBody("");
    setFormError("");
    setDialogOpen(true);
  };

  const openEditDialog = (review: Review) => {
    setEditingReview(review);
    setProductId(review.productId);
    setRating(review.rating);
    setTitle(review.title);
    setBody(review.body);
    setFormError("");
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError("Please enter a short review headline.");
      return;
    }
    if (!body.trim()) {
      setFormError("Please write your product review.");
      return;
    }

    if (editingReview) {
      const result = updateReview(editingReview.id, {
        rating,
        title,
        body,
      });
      if (result.ok) {
        toast.success("Review updated and queued for moderation", {
          description: "Status set back to Pending while our team reviews it.",
        });
        setDialogOpen(false);
      } else {
        setFormError(result.error);
      }
      return;
    }

    const result = await addReview({
      productId,
      rating,
      title,
      body,
      verifiedPurchase: deliveredProductIds.has(productId),
    });
    if (result.ok) {
      toast.success("Review submitted for moderation", {
        description: "Thank you! Your review is now Pending approval.",
      });
      setDialogOpen(false);
    } else {
      setFormError(result.error);
    }
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const deleted = deleteReview(deleteTarget.id);
    if (deleted) {
      toast.success("Review deleted");
    } else {
      toast.error("Unable to delete review");
    }
    setDeleteTarget(null);
  };

  const editingProduct = editingReview
    ? productsById.get(editingReview.productId)
    : null;

  return (
    <div className="space-y-6">
      {/* Header & Filter Controls */}
      <div className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
              Reviews I Wrote
            </h1>
            <p className="text-sm text-zinc-600">
              Share feedback on delivered items and track moderation status for
              your published reviews.
            </p>
          </div>

          <Button
            type="button"
            onClick={openCreateDialog}
            className="bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <Plus className="size-4" />
            <span>Write a Review</span>
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {FILTER_TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                    : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900"
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Reviews List or Empty State */}
      {filteredReviews.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
            <Star className="size-5" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-zinc-900">
            {customerReviews.length === 0
              ? "You haven't written any reviews yet"
              : "No reviews match this filter"}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-zinc-500">
            {customerReviews.length === 0
              ? "Tell other ShopMate shoppers how your gear performs in daily use."
              : "Switch tabs or submit a new product review."}
          </p>
          <Button
            type="button"
            onClick={openCreateDialog}
            className="mt-6 bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <Plus className="size-4" />
            <span>Write a Review</span>
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredReviews.map((review) => {
            const product = productsById.get(review.productId);
            const productImage =
              product?.images.find((img) => img.isPrimary) ??
              product?.images[0];

            return (
              <article
                key={review.id}
                className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <Link
                      href={product ? `/p/${product.slug}` : "/search"}
                      className="relative size-14 shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100"
                    >
                      {productImage ? (
                        <Image
                          src={productImage.url}
                          alt={product?.name ?? "Reviewed product"}
                          fill
                          sizes="56px"
                          className="object-cover"
                        />
                      ) : null}
                    </Link>

                    <div className="min-w-0 space-y-1">
                      <Link
                        href={product ? `/p/${product.slug}` : "/search"}
                        className="block truncate text-sm font-semibold text-zinc-900 transition-colors hover:text-indigo-600"
                      >
                        {product?.name ?? "ShopMate Product"}
                      </Link>
                      <div className="flex flex-wrap items-center gap-2.5 text-xs text-zinc-500">
                        <StarRatingDisplay rating={review.rating} />
                        <span>Posted {formatDate(review.createdAt)}</span>
                        {review.verifiedPurchase ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="size-3.5" />
                            <span>Verified Purchase</span>
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <StatusBadge status={review.status} />
                </div>

                <div className="mt-4 space-y-1.5">
                  <h2 className="text-base font-semibold text-zinc-900">
                    {review.title}
                  </h2>
                  <p className="text-sm leading-relaxed text-zinc-600">
                    {review.body}
                  </p>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-4">
                  <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
                    <ThumbsUp className="size-3.5 text-zinc-400" />
                    <span className="font-mono font-medium text-zinc-700">
                      {review.helpfulCount}
                    </span>
                    <span>
                      helpful {review.helpfulCount === 1 ? "vote" : "votes"}
                    </span>
                  </span>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openEditDialog(review)}
                      className="border-zinc-200 text-zinc-700 hover:bg-zinc-50"
                    >
                      <Pencil className="size-3.5" />
                      <span>Edit</span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDeleteTarget(review)}
                      className="border-zinc-200 text-zinc-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="size-3.5" />
                      <span>Delete</span>
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Write / Edit Review Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="p-6 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              {editingReview ? "Edit Review" : "Write a Product Review"}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              {editingReview
                ? "Editing a published review resets its status to Pending for re-moderation."
                : "New reviews enter Pending moderation before appearing on the storefront."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            {editingReview ? (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm font-medium text-zinc-900">
                {editingProduct?.name ?? "Selected Product"}
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Product <span className="text-rose-600">*</span>
                </label>
                <Select value={productId} onValueChange={setProductId}>
                  <SelectTrigger className="w-full bg-white">
                    <SelectValue placeholder="Choose a product" />
                  </SelectTrigger>
                  <SelectContent>
                    {purchasedProducts.length > 0 ? (
                      <SelectGroup>
                        <SelectLabel>From Your Delivered Orders</SelectLabel>
                        {purchasedProducts.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ) : null}
                    <SelectGroup>
                      <SelectLabel>Storefront Catalog</SelectLabel>
                      {catalogProducts.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Rating <span className="text-rose-600">*</span>
              </label>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((starValue) => {
                  const active = starValue <= rating;
                  return (
                    <button
                      key={starValue}
                      type="button"
                      onClick={() => setRating(starValue)}
                      aria-label={`Rate ${starValue} out of 5 stars`}
                      className="rounded-md p-1 transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                    >
                      <Star
                        className={cn(
                          "size-6",
                          active
                            ? "fill-amber-400 text-amber-400"
                            : "fill-zinc-100 text-zinc-300"
                        )}
                      />
                    </button>
                  );
                })}
                <span className="ml-2 font-mono text-xs font-medium text-zinc-600">
                  {rating}/5
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Review Headline <span className="text-rose-600">*</span>
              </label>
              <Input
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setFormError("");
                }}
                placeholder="Summarize your experience in a few words"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Your Review <span className="text-rose-600">*</span>
              </label>
              <textarea
                rows={4}
                value={body}
                onChange={(e) => {
                  setBody(e.target.value);
                  setFormError("");
                }}
                placeholder="What stood out about build quality, fit, or everyday performance?"
                className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 focus:outline-none"
              />
            </div>

            {formError ? (
              <p className="text-xs font-medium text-rose-600">{formError}</p>
            ) : null}

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                {editingReview ? "Save & Re-submit" : "Submit Review"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="p-6 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              Delete Review?
            </DialogTitle>
            <DialogDescription className="text-sm text-zinc-600">
              Are you sure you want to permanently remove your review titled{" "}
              <span className="font-medium text-zinc-900">
                &ldquo;{deleteTarget?.title}&rdquo;
              </span>
              ?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              className="border-zinc-200"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleConfirmDelete}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              Delete Review
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

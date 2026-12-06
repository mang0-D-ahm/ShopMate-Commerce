"use client";

import { cn } from "cn";
import {
  CheckCircle2,
  Heart,
  MessageCircleQuestion,
  Minus,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Star,
  ThumbsUp,
  Truck,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCart, setLiveVariantStock } from "@/context/cart-context";
import { useWishlist } from "@/hooks/use-wishlist";
import { apiGet, apiPost, getErrorMessage, IS_API_MODE } from "@/lib/api-client";
import type { VariantWarehouseStock } from "@/lib/api-mock";
import { formatDate, formatMoney } from "@/lib/format";
import type {
  Brand,
  Category,
  Product,
  ProductQuestion,
  Review,
} from "@/types/commerce";
import { ProductGallery } from "./product-gallery";

interface ProductDetailClientProps {
  product: Product;
  category: Category | null;
  brand: Brand | null;
  initialReviews: Review[];
  initialQuestions: ProductQuestion[];
  availableStockByVariant: Record<string, number>;
  reorderPointByVariant: Record<string, number>;
  warehouseStockByVariant: Record<string, VariantWarehouseStock[]>;
}

export function ProductDetailClient({
  product,
  category,
  brand,
  initialReviews,
  initialQuestions,
  availableStockByVariant,
  reorderPointByVariant,
  warehouseStockByVariant,
}: ProductDetailClientProps) {
  const { addItem } = useCart();
  const { isWishlisted, toggleWishlist } = useWishlist();

  const defaultVariant =
    product.variants.find((variant) => variant.isDefault) ??
    product.variants[0];

  const [selectedVariantId, setSelectedVariantId] = React.useState(
    defaultVariant?.id ?? ""
  );
  const [quantity, setQuantity] = React.useState(1);
  const [activeTab, setActiveTab] = React.useState<"specs" | "reviews" | "qa">(
    "specs"
  );

  // Reviews interactive state
  const [reviews, setReviews] = React.useState<Review[]>(initialReviews);
  const [helpfulVotedIds, setHelpfulVotedIds] = React.useState<string[]>([]);
  const [reviewDialogOpen, setReviewDialogOpen] = React.useState(false);
  const [reviewRating, setReviewRating] = React.useState(5);
  const [reviewTitle, setReviewTitle] = React.useState("");
  const [reviewBody, setReviewBody] = React.useState("");
  const [reviewAuthor, setReviewAuthor] = React.useState("");

  // Q&A interactive state
  const [questions, setQuestions] =
    React.useState<ProductQuestion[]>(initialQuestions);
  const [newQuestionText, setNewQuestionText] = React.useState("");
  const [liveStockMap, setLiveStockMap] = React.useState<Record<string, number>>(
    availableStockByVariant
  );

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    let cancelled = false;
    void apiGet<{
      variants?: Array<{ id: string; availableStock: number }>;
      reviews?: Review[];
      questions?: ProductQuestion[];
    }>(`/v1/store/products/${encodeURIComponent(product.slug)}`, {
      realm: "customer",
    })
      .then((res) => {
        if (cancelled) return;
        if (Array.isArray(res.reviews)) {
          setReviews(res.reviews);
        }
        if (Array.isArray(res.questions)) {
          setQuestions(res.questions);
        }
        if (Array.isArray(res.variants)) {
          const nextStock: Record<string, number> = {};
          for (const v of res.variants) {
            nextStock[v.id] = v.availableStock;
            setLiveVariantStock(v.id, v.availableStock);
          }
          setLiveStockMap(nextStock);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [product.slug]);

  const tabsRef = React.useRef<HTMLDivElement>(null);

  const selectedVariant =
    product.variants.find((variant) => variant.id === selectedVariantId) ??
    defaultVariant;

  const selectedIndex = Math.max(
    0,
    product.variants.findIndex((v) => v.id === selectedVariant?.id)
  );
  const mappedGalleryImageId =
    product.images.length > 1
      ? product.images[selectedIndex % product.images.length]?.id
      : product.images[0]?.id;

  const availableStock = selectedVariant
    ? (liveStockMap[selectedVariant.id] ?? 0)
    : 0;
  const reorderPoint = selectedVariant
    ? (reorderPointByVariant[selectedVariant.id] ?? 10)
    : 10;
  const warehouseRows = selectedVariant
    ? (warehouseStockByVariant[selectedVariant.id] ?? [])
    : [];

  const primaryDispatchWarehouse =
    [...warehouseRows]
      .filter((row) => row.available > 0)
      .sort((a, b) => b.available - a.available)[0] ?? null;

  const effectiveQuantity =
    availableStock <= 0 ? 1 : Math.min(quantity, availableStock);

  const wishlisted = isWishlisted(product.id);

  const handleSelectVariant = (variantId: string) => {
    setSelectedVariantId(variantId);
    const nextStock = availableStockByVariant[variantId] ?? 0;
    if (nextStock > 0) {
      setQuantity((prev) => Math.min(prev, nextStock));
    } else {
      setQuantity(1);
    }
  };

  const handleAddToCart = async () => {
    if (!selectedVariant || availableStock <= 0) return;
    const primaryImage =
      product.images.find((img) => img.isPrimary) ?? product.images[0];

    const result = await addItem({
      productId: product.id,
      productSlug: product.slug,
      variantId: selectedVariant.id,
      sku: selectedVariant.sku,
      productName: product.name,
      variantTitle: selectedVariant.title,
      imageUrl: primaryImage?.url ?? "",
      unitPriceCents: selectedVariant.priceCents,
      quantity: effectiveQuantity,
    });

    if (result.added && !result.clamped) {
      toast.success(`Added ${product.name} to cart`, {
        description: `${effectiveQuantity} × ${selectedVariant.title} · ${formatMoney(selectedVariant.priceCents * effectiveQuantity)}`,
      });
    }
  };

  const handleToggleWishlist = () => {
    const added = toggleWishlist(product.id);
    toast.success(
      added ? "Saved to your wishlist" : "Removed from your wishlist",
      {
        description: product.name,
      }
    );
  };

  const scrollToReviews = () => {
    setActiveTab("reviews");
    tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const toggleHelpful = (reviewId: string) => {
    const alreadyVoted = helpfulVotedIds.includes(reviewId);
    setHelpfulVotedIds((prev) =>
      alreadyVoted
        ? prev.filter((id) => id !== reviewId)
        : [...prev, reviewId]
    );
    setReviews((prev) =>
      prev.map((rev) =>
        rev.id === reviewId
          ? {
              ...rev,
              helpfulCount: Math.max(
                0,
                rev.helpfulCount + (alreadyVoted ? -1 : 1)
              ),
            }
          : rev
      )
    );
  };

  const handleSubmitReview = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!reviewTitle.trim() || !reviewBody.trim()) return;

    if (IS_API_MODE) {
      try {
        const created = await apiPost<Review>(
          "/v1/account/reviews",
          {
            productId: product.id,
            rating: reviewRating,
            title: reviewTitle.trim(),
            body: reviewBody.trim(),
          },
          { realm: "customer" }
        );
        setReviews((prev) => [created, ...prev]);
        setReviewDialogOpen(false);
        setReviewRating(5);
        setReviewTitle("");
        setReviewBody("");
        setReviewAuthor("");
        toast.success("Review submitted for moderation", {
          description:
            "Your feedback is queued with Pending Moderation status.",
        });
      } catch (err) {
        toast.error(
          getErrorMessage(err, "Sign in as a customer to submit a review.")
        );
      }
      return;
    }

    const submitted: Review = {
      id: `rev-local-${reviews.length + 1}`,
      productId: product.id,
      customerId: "cust-01",
      authorName: reviewAuthor.trim() || "Clara Vance",
      rating: reviewRating,
      title: reviewTitle.trim(),
      body: reviewBody.trim(),
      verifiedPurchase: true,
      status: "pending",
      helpfulCount: 0,
      createdAt: new Date().toISOString(),
    };

    setReviews((prev) => [submitted, ...prev]);
    setReviewDialogOpen(false);
    setReviewRating(5);
    setReviewTitle("");
    setReviewBody("");
    setReviewAuthor("");

    toast.success("Review submitted for moderation", {
      description:
        "Your feedback is queued with Pending Moderation status.",
    });
  };

  const handleSubmitQuestion = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = newQuestionText.trim();
    if (!cleaned) return;

    if (IS_API_MODE) {
      try {
        const created = await apiPost<ProductQuestion>(
          "/v1/account/questions",
          { productId: product.id, question: cleaned },
          { realm: "customer" }
        );
        setQuestions((prev) => [created, ...prev]);
        setNewQuestionText("");
        toast.success("Question posted", {
          description:
            "Our product specialists or verified buyers will respond shortly.",
        });
      } catch (err) {
        toast.error(
          getErrorMessage(err, "Sign in as a customer to post a question.")
        );
      }
      return;
    }

    const nextQuestion: ProductQuestion = {
      id: `pq-local-${questions.length + 1}`,
      productId: product.id,
      customerId: "cust-01",
      authorName: "Clara Vance",
      question: cleaned,
      answers: [],
      createdAt: new Date().toISOString(),
    };

    setQuestions((prev) => [nextQuestion, ...prev]);
    setNewQuestionText("");
    toast.success("Question posted", {
      description:
        "Our product specialists or verified buyers will respond shortly.",
    });
  };

  const savingsCents =
    selectedVariant?.compareAtCents &&
    selectedVariant.compareAtCents > selectedVariant.priceCents
      ? selectedVariant.compareAtCents - selectedVariant.priceCents
      : 0;

  // Rating breakdown distribution across stars 5 -> 1
  const approvedReviews = reviews.filter((r) => r.status === "approved");
  const totalBreakdownBase =
    approvedReviews.length > 0 ? approvedReviews.length : 1;
  const starBreakdown = [5, 4, 3, 2, 1].map((stars) => {
    const count = approvedReviews.filter((r) => r.rating === stars).length;
    const pct =
      approvedReviews.length > 0
        ? Math.round((count / totalBreakdownBase) * 100)
        : stars === Math.round(product.ratingAvg)
          ? 78
          : stars === 4
            ? 16
            : stars === 3
              ? 6
              : 0;
    return { stars, count, pct };
  });

  return (
    <div className="space-y-14">
      {/* Top 2-Column Split: Gallery + Buy Box */}
      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-14">
        <div className="lg:col-span-7">
          <ProductGallery
            images={product.images}
            productName={product.name}
            activeImageId={mappedGalleryImageId}
          />
        </div>

        {/* Right Column: Buy Box */}
        <div className="space-y-6 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-7 lg:col-span-5">
          {/* Header & Pricing */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {brand ? (
                <Link
                  href={`/search?brand=${brand.slug}`}
                  className="text-xs font-semibold tracking-wide text-indigo-600 uppercase transition-colors hover:text-indigo-700"
                >
                  {brand.name}
                </Link>
              ) : (
                <span className="text-xs font-semibold tracking-wide text-indigo-600 uppercase">
                  ShopMate
                </span>
              )}

              {selectedVariant ? (
                <span className="font-mono text-xs text-zinc-500">
                  SKU: {selectedVariant.sku}
                </span>
              ) : null}
            </div>

            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
              {product.name}
            </h1>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={scrollToReviews}
                className="inline-flex items-center gap-1.5 text-sm text-zinc-700 transition-colors hover:text-indigo-600"
              >
                <span className="inline-flex items-center gap-0.5">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <Star
                      key={idx}
                      className={cn(
                        "size-4",
                        idx < Math.round(product.ratingAvg)
                          ? "fill-amber-400 text-amber-400"
                          : "fill-zinc-200 text-zinc-200"
                      )}
                    />
                  ))}
                </span>
                <span className="font-semibold text-zinc-900">
                  {product.ratingAvg.toFixed(1)}
                </span>
                <span className="text-zinc-500">
                  ({product.ratingCount} reviews)
                </span>
              </button>

              {category ? (
                <Link
                  href={`/c/${category.slug}`}
                  className="rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 text-xs font-medium text-zinc-600 transition-colors hover:border-zinc-300 hover:text-zinc-900"
                >
                  {category.name}
                </Link>
              ) : null}
            </div>

            <p className="text-sm leading-relaxed text-zinc-600">
              {product.shortDesc}
            </p>

            {/* Dynamic Pricing */}
            <div className="flex flex-wrap items-baseline gap-2.5 pt-1">
              <span className="font-mono text-2xl font-semibold tracking-tight text-zinc-900">
                {formatMoney(selectedVariant?.priceCents ?? 0)}
              </span>
              {selectedVariant?.compareAtCents ? (
                <span className="font-mono text-sm text-zinc-400 line-through">
                  {formatMoney(selectedVariant.compareAtCents)}
                </span>
              ) : null}
              {savingsCents > 0 ? (
                <Badge className="status-emerald border font-mono text-[11px]">
                  Save {formatMoney(savingsCents)}
                </Badge>
              ) : null}
            </div>
          </div>

          <Separator />

          {/* Interactive Variant Selector */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold tracking-wide text-zinc-900 uppercase">
                Select Option
              </span>
              <span className="font-medium text-zinc-600">
                {selectedVariant?.title}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {product.variants.map((variant) => {
                const isSelected = selectedVariant?.id === variant.id;
                const variantStock = availableStockByVariant[variant.id] ?? 0;
                const isOutOfStock = variantStock <= 0;

                return (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => handleSelectVariant(variant.id)}
                    className={cn(
                      "rounded-lg border px-3.5 py-2 text-left text-xs font-medium transition-all",
                      isSelected
                        ? "border-indigo-600 bg-indigo-50/60 text-indigo-700 shadow-2xs"
                        : isOutOfStock
                          ? "border-dashed border-zinc-200 bg-zinc-50 text-zinc-400 hover:border-zinc-300"
                          : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
                    )}
                  >
                    <span className={cn(isOutOfStock && "line-through")}>
                      {variant.title}
                    </span>
                    {isOutOfStock ? (
                      <span className="ml-1.5 text-[10px] text-rose-600">
                        (Out)
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Real-Time Stock Indicator */}
          <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3.5">
            {availableStock <= 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="status-rose inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium">
                  Out of Stock
                </span>
                <span className="text-xs text-zinc-500">
                  Restock pending at regional hubs
                </span>
              </div>
            ) : availableStock <= reorderPoint ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="status-amber inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium">
                  Low Stock — Only {availableStock} left
                </span>
                {primaryDispatchWarehouse ? (
                  <span className="text-xs text-zinc-600">
                    Ships from {primaryDispatchWarehouse.city},{" "}
                    {primaryDispatchWarehouse.state}
                  </span>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="status-emerald inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium">
                  <CheckCircle2 className="size-3" />
                  In Stock ({availableStock} available)
                </span>
                {primaryDispatchWarehouse ? (
                  <span className="text-xs text-zinc-600">
                    Ready to ship from {primaryDispatchWarehouse.city},{" "}
                    {primaryDispatchWarehouse.state}
                  </span>
                ) : null}
              </div>
            )}
          </div>

          {/* Purchase Actions */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              {/* Quantity Stepper */}
              <div className="inline-flex h-11 items-center rounded-lg border border-zinc-200 bg-white">
                <button
                  type="button"
                  onClick={() =>
                    setQuantity((prev) => Math.max(1, prev - 1))
                  }
                  disabled={availableStock <= 0 || effectiveQuantity <= 1}
                  aria-label="Decrease quantity"
                  className="flex h-full w-10 items-center justify-center text-zinc-600 transition-colors hover:text-zinc-900 disabled:pointer-events-none disabled:opacity-40"
                >
                  <Minus className="size-3.5" />
                </button>
                <span className="min-w-9 text-center font-mono text-sm font-semibold text-zinc-900">
                  {effectiveQuantity}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setQuantity((prev) =>
                      Math.min(Math.max(1, availableStock), prev + 1)
                    )
                  }
                  disabled={
                    availableStock <= 0 || effectiveQuantity >= availableStock
                  }
                  aria-label="Increase quantity"
                  className="flex h-full w-10 items-center justify-center text-zinc-600 transition-colors hover:text-zinc-900 disabled:pointer-events-none disabled:opacity-40"
                >
                  <Plus className="size-3.5" />
                </button>
              </div>

              {/* Primary Add to Cart CTA */}
              <Button
                type="button"
                size="lg"
                onClick={handleAddToCart}
                disabled={!selectedVariant || availableStock <= 0}
                className="h-11 flex-1 bg-indigo-600 text-sm font-medium text-white shadow-xs hover:bg-indigo-700"
              >
                <ShoppingBag className="size-4" />
                <span>
                  {availableStock <= 0 ? "Out of Stock" : "Add to Cart"}
                </span>
              </Button>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={handleToggleWishlist}
              className={cn(
                "h-10 w-full border-zinc-200 bg-white text-sm font-medium transition-colors",
                wishlisted
                  ? "border-rose-200 bg-rose-50/50 text-rose-700 hover:bg-rose-50"
                  : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
              )}
            >
              <Heart
                className={cn(
                  "size-4",
                  wishlisted ? "fill-rose-600 text-rose-600" : "text-zinc-500"
                )}
              />
              <span>{wishlisted ? "Saved in Wishlist" : "Add to Wishlist"}</span>
            </Button>
          </div>

          <Separator />

          {/* Compact Fulfillment Highlights */}
          <ul className="space-y-2.5 text-xs text-zinc-600">
            <li className="flex items-center gap-2.5">
              <Truck className="size-4 shrink-0 text-indigo-600" />
              <span>Ships from US warehouses (Newark, Dallas &amp; Reno)</span>
            </li>
            <li className="flex items-center gap-2.5">
              <RotateCcw className="size-4 shrink-0 text-indigo-600" />
              <span>30-day easy returns with instant self-service RMA</span>
            </li>
            <li className="flex items-center gap-2.5">
              <ShieldCheck className="size-4 shrink-0 text-indigo-600" />
              <span>Simulated payment ready at checkout</span>
            </li>
          </ul>
        </div>
      </div>

      {/* Tabbed Details Section: Specs, Reviews, Q&A */}
      <div
        id="product-details-tabs"
        ref={tabsRef}
        className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8"
      >
        <Tabs
          value={activeTab}
          onValueChange={(value) =>
            setActiveTab(value as "specs" | "reviews" | "qa")
          }
          className="space-y-6"
        >
          <TabsList className="h-auto flex-wrap gap-1 rounded-lg bg-zinc-100 p-1">
            <TabsTrigger value="specs" className="px-4 py-2 text-sm">
              Description &amp; Specs
            </TabsTrigger>
            <TabsTrigger value="reviews" className="px-4 py-2 text-sm">
              Reviews ({reviews.length})
            </TabsTrigger>
            <TabsTrigger value="qa" className="px-4 py-2 text-sm">
              Q&amp;A ({questions.length})
            </TabsTrigger>
          </TabsList>

          {/* Description & Specs Tab */}
          <TabsContent value="specs" className="space-y-6 pt-2">
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-5">
                <h2 className="text-lg font-semibold text-zinc-900">
                  Overview
                </h2>
                <p className="text-sm leading-relaxed text-zinc-600">
                  {product.description}
                </p>
                {product.tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-2">
                    {product.tags.map((tag) => (
                      <Badge
                        key={tag}
                        variant="outline"
                        className="border-zinc-200 bg-zinc-50 text-xs font-normal text-zinc-600"
                      >
                        #{tag}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="space-y-3 lg:col-span-7">
                <h3 className="text-lg font-semibold text-zinc-900">
                  Specifications
                </h3>
                <div className="overflow-hidden rounded-lg border border-zinc-200">
                  <Table>
                    <TableBody>
                      {Object.entries(product.specs).map(([key, val]) => (
                        <TableRow key={key} className="border-zinc-200">
                          <TableCell className="w-2/5 bg-zinc-50/80 text-xs font-medium text-zinc-600">
                            {key}
                          </TableCell>
                          <TableCell className="text-sm text-zinc-900">
                            {val}
                          </TableCell>
                        </TableRow>
                      ))}
                      {selectedVariant ? (
                        <>
                          <TableRow className="border-zinc-200">
                            <TableCell className="w-2/5 bg-zinc-50/80 text-xs font-medium text-zinc-600">
                              Active Variant SKU
                            </TableCell>
                            <TableCell className="font-mono text-xs font-semibold text-zinc-900">
                              {selectedVariant.sku}
                            </TableCell>
                          </TableRow>
                          <TableRow className="border-zinc-200">
                            <TableCell className="w-2/5 bg-zinc-50/80 text-xs font-medium text-zinc-600">
                              Shipping Weight
                            </TableCell>
                            <TableCell className="font-mono text-xs text-zinc-900">
                              {selectedVariant.weightGrams} g
                            </TableCell>
                          </TableRow>
                        </>
                      ) : null}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </div>
          </TabsContent>

          {/* Reviews Tab */}
          <TabsContent value="reviews" className="space-y-8 pt-2">
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
              {/* Aggregate Rating Summary Card */}
              <div className="space-y-5 rounded-lg border border-zinc-200 bg-zinc-50/70 p-5 lg:col-span-4">
                <div className="space-y-1">
                  <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
                    Customer Rating
                  </p>
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-mono text-4xl font-semibold text-zinc-900">
                      {product.ratingAvg.toFixed(1)}
                    </span>
                    <span className="text-sm text-zinc-500">
                      out of 5 ({product.ratingCount} ratings)
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  {starBreakdown.map((row) => (
                    <div
                      key={row.stars}
                      className="flex items-center gap-2.5 text-xs"
                    >
                      <span className="w-8 font-mono font-medium text-zinc-700">
                        {row.stars}★
                      </span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-200">
                        <div
                          className="h-full rounded-full bg-amber-400"
                          style={{ width: `${row.pct}%` }}
                        />
                      </div>
                      <span className="w-9 text-right font-mono text-zinc-500">
                        {row.pct}%
                      </span>
                    </div>
                  ))}
                </div>

                <Dialog
                  open={reviewDialogOpen}
                  onOpenChange={setReviewDialogOpen}
                >
                  <DialogTrigger asChild>
                    <Button className="w-full bg-indigo-600 text-white hover:bg-indigo-700">
                      Write a Review
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="bg-white sm:max-w-md">
                    <DialogHeader>
                      <DialogTitle className="text-base font-semibold text-zinc-900">
                        Review {product.name}
                      </DialogTitle>
                      <DialogDescription className="text-xs text-zinc-500">
                        New reviews are posted with Pending Moderation status
                        before public verification.
                      </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleSubmitReview} className="space-y-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-700">
                          Rating
                        </label>
                        <div className="flex items-center gap-1.5">
                          {[1, 2, 3, 4, 5].map((starValue) => (
                            <button
                              key={starValue}
                              type="button"
                              onClick={() => setReviewRating(starValue)}
                              aria-label={`Rate ${starValue} stars`}
                              className="rounded-md p-1 transition-colors hover:bg-zinc-100"
                            >
                              <Star
                                className={cn(
                                  "size-5",
                                  starValue <= reviewRating
                                    ? "fill-amber-400 text-amber-400"
                                    : "text-zinc-300"
                                )}
                              />
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="review-author"
                          className="text-xs font-medium text-zinc-700"
                        >
                          Your Name
                        </label>
                        <Input
                          id="review-author"
                          value={reviewAuthor}
                          onChange={(e) => setReviewAuthor(e.target.value)}
                          placeholder="Clara Vance"
                          className="bg-white"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="review-title"
                          className="text-xs font-medium text-zinc-700"
                        >
                          Review Headline
                        </label>
                        <Input
                          id="review-title"
                          required
                          value={reviewTitle}
                          onChange={(e) => setReviewTitle(e.target.value)}
                          placeholder="Summarize your experience"
                          className="bg-white"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="review-body"
                          className="text-xs font-medium text-zinc-700"
                        >
                          Comment
                        </label>
                        <textarea
                          id="review-body"
                          required
                          rows={4}
                          value={reviewBody}
                          onChange={(e) => setReviewBody(e.target.value)}
                          placeholder="Share build quality, sizing, or daily usage notes..."
                          className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus-visible:border-indigo-600 focus-visible:ring-2 focus-visible:ring-indigo-600/20 focus-visible:outline-none"
                        />
                      </div>

                      <DialogFooter className="bg-transparent px-0 pt-2 pb-0">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setReviewDialogOpen(false)}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          className="bg-indigo-600 text-white hover:bg-indigo-700"
                        >
                          Submit Review
                        </Button>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              </div>

              {/* Reviews List */}
              <div className="space-y-4 lg:col-span-8">
                {reviews.length === 0 ? (
                  <div className="rounded-lg border border-zinc-200 bg-zinc-50/60 p-8 text-center">
                    <p className="text-sm font-medium text-zinc-900">
                      No published reviews yet
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Be the first customer to review {product.name}.
                    </p>
                  </div>
                ) : (
                  reviews.map((review) => {
                    const voted = helpfulVotedIds.includes(review.id);
                    return (
                      <article
                        key={review.id}
                        className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-0.5">
                              {Array.from({ length: 5 }).map((_, idx) => (
                                <Star
                                  key={idx}
                                  className={cn(
                                    "size-3.5",
                                    idx < review.rating
                                      ? "fill-amber-400 text-amber-400"
                                      : "fill-zinc-200 text-zinc-200"
                                  )}
                                />
                              ))}
                            </span>
                            <h3 className="text-sm font-semibold text-zinc-900">
                              {review.title}
                            </h3>
                          </div>

                          <div className="flex items-center gap-2">
                            {review.status === "pending" ? (
                              <StatusBadge
                                status="pending"
                                label="Pending Moderation"
                              />
                            ) : null}
                            {review.verifiedPurchase ? (
                              <Badge
                                variant="outline"
                                className="border-emerald-200 bg-emerald-50 text-[11px] text-emerald-700"
                              >
                                Verified Purchase
                              </Badge>
                            ) : null}
                          </div>
                        </div>

                        <p className="text-sm leading-relaxed text-zinc-600">
                          {review.body}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-zinc-500">
                          <span>
                            {review.authorName} · {formatDate(review.createdAt)}
                          </span>

                          <button
                            type="button"
                            onClick={() => toggleHelpful(review.id)}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                              voted
                                ? "border-indigo-200 bg-indigo-50 text-indigo-600"
                                : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                            )}
                          >
                            <ThumbsUp className="size-3" />
                            <span>Helpful ({review.helpfulCount})</span>
                          </button>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </div>
          </TabsContent>

          {/* Q&A Tab */}
          <TabsContent value="qa" className="space-y-6 pt-2">
            <form
              onSubmit={handleSubmitQuestion}
              className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-zinc-50/70 p-4 sm:flex-row sm:items-center"
            >
              <div className="relative flex-1">
                <MessageCircleQuestion className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
                <Input
                  value={newQuestionText}
                  onChange={(e) => setNewQuestionText(e.target.value)}
                  placeholder="Ask a question about sizing, compatibility, or materials..."
                  aria-label="Ask a product question"
                  className="h-10 bg-white pl-9"
                />
              </div>
              <Button
                type="submit"
                className="h-10 shrink-0 bg-indigo-600 px-5 text-white hover:bg-indigo-700"
              >
                Ask a Question
              </Button>
            </form>

            {questions.length === 0 ? (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50/50 p-8 text-center">
                <p className="text-sm font-medium text-zinc-900">
                  No questions asked yet
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Submit a question above to hear from our catalog team or
                  verified owners.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {questions.map((item) => (
                  <div
                    key={item.id}
                    className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-zinc-900">
                        Q: {item.question}
                      </p>
                      <span className="text-xs text-zinc-500">
                        {item.authorName} · {formatDate(item.createdAt)}
                      </span>
                    </div>

                    {item.answers.length > 0 ? (
                      <div className="space-y-2.5 border-l-2 border-indigo-200 pl-4">
                        {item.answers.map((answer) => (
                          <div key={answer.id} className="space-y-1">
                            <p className="text-sm text-zinc-700">
                              <span className="font-semibold text-zinc-900">
                                A:{" "}
                              </span>
                              {answer.body}
                            </p>
                            <div className="flex items-center gap-2 text-xs text-zinc-500">
                              <span>{answer.authorName}</span>
                              {answer.authorRole === "staff" ? (
                                <Badge
                                  variant="outline"
                                  className="border-indigo-200 bg-indigo-50 text-[10px] text-indigo-700"
                                >
                                  ShopMate Staff
                                </Badge>
                              ) : null}
                              <span>· {formatDate(answer.createdAt)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-zinc-500 italic">
                        Awaiting specialist or community answer.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

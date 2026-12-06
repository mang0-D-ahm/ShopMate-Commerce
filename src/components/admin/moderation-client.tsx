"use client";

import { cn } from "cn";
import {
  CheckCircle2,
  Eye,
  Flag,
  HelpCircle,
  MessageSquare,
  Search,
  Send,
  Star,
  ThumbsUp,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/auth-context";
import { useCatalog } from "@/context/catalog-context";
import { useContent } from "@/context/content-context";
import { canModerateContent } from "@/lib/commerce-rules";
import { formatDate } from "@/lib/format";
import type { ReviewStatus } from "@/types/commerce";

type ReviewFilterStatus = "all" | ReviewStatus;

const REVIEW_FILTER_CHIPS: { key: ReviewFilterStatus; label: string }[] = [
  { key: "all", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "flagged", label: "Flagged" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
];

export function ModerationSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

export function ModerationClient() {
  const { currentUser } = useAuth();
  const { products } = useCatalog();
  const { reviews, questions, moderateReview, answerQuestion, deleteQuestion } =
    useContent();

  const [reviewSearch, setReviewSearch] = React.useState("");
  const [reviewStatusFilter, setReviewStatusFilter] =
    React.useState<ReviewFilterStatus>("all");
  const [unansweredOnly, setUnansweredOnly] = React.useState(false);
  const [answerDrafts, setAnswerDrafts] = React.useState<
    Record<string, string>
  >({});

  const canModerate = canModerateContent(currentUser?.staffRole);
  const actorName = currentUser?.fullName ?? "ShopMate Staff";

  const productsById = React.useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const kpis = React.useMemo(() => {
    const pendingReviews = reviews.filter((r) => r.status === "pending").length;
    const flaggedReviews = reviews.filter((r) => r.status === "flagged").length;
    const unansweredQuestions = questions.filter(
      (q) => q.answers.length === 0
    ).length;
    return { pendingReviews, flaggedReviews, unansweredQuestions };
  }, [reviews, questions]);

  const filteredReviews = React.useMemo(() => {
    const q = reviewSearch.trim().toLowerCase();
    return reviews.filter((r) => {
      if (reviewStatusFilter !== "all" && r.status !== reviewStatusFilter) {
        return false;
      }
      if (q) {
        const productName =
          productsById.get(r.productId)?.name.toLowerCase() ?? "";
        const haystack =
          `${productName} ${r.authorName} ${r.title} ${r.body}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [reviews, reviewStatusFilter, reviewSearch, productsById]);

  const filteredQuestions = React.useMemo(() => {
    if (!unansweredOnly) return questions;
    return questions.filter((q) => q.answers.length === 0);
  }, [questions, unansweredOnly]);

  const handleModerate = async (reviewId: string, nextStatus: ReviewStatus) => {
    const res = await moderateReview(reviewId, nextStatus);
    if (res.ok) {
      toast.success(`Review marked as ${nextStatus}`);
    } else {
      toast.error(res.error);
    }
  };

  const handlePostAnswer = async (questionId: string) => {
    const body = answerDrafts[questionId] ?? "";
    const res = await answerQuestion(questionId, {
      authorName: actorName,
      body,
    });
    if (res.ok) {
      setAnswerDrafts((prev) => ({ ...prev, [questionId]: "" }));
      toast.success("Official staff answer posted");
    } else {
      toast.error(res.error);
    }
  };

  const handleRemoveQuestion = async (questionId: string) => {
    const res = await deleteQuestion(questionId);
    if (res.ok) {
      toast.info("Question removed from moderation queue");
    } else {
      toast.error(res.error);
    }
  };

  return (
    <div className="space-y-6">
      {!canModerate ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>Read-Only Moderation View:</strong> Approving/rejecting
            reviews or answering product Q&amp;As requires Catalog, Support, Store
            Manager, or Super Admin access.
          </span>
        </div>
      ) : null}

      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Reviews &amp; Q&amp;A Moderation
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Review pending product feedback, triage flagged spam, and publish
          official catalog answers to shopper questions.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Pending Reviews
            </span>
            <MessageSquare className="size-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.pendingReviews}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Flagged Reviews
            </span>
            <Flag className="size-4 text-rose-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-rose-700">
            {kpis.flaggedReviews}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600">
              Unanswered Questions
            </span>
            <HelpCircle className="size-4 text-indigo-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-900">
            {kpis.unansweredQuestions}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="reviews" className="space-y-5">
        <TabsList className="h-auto flex-wrap rounded-xl border border-zinc-200 bg-white p-1.5 shadow-sm">
          <TabsTrigger
            value="reviews"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Product Reviews ({reviews.length})
          </TabsTrigger>
          <TabsTrigger
            value="qa"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Product Q&amp;A ({questions.length})
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Product Reviews */}
        <TabsContent value="reviews" className="space-y-4">
          <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {REVIEW_FILTER_CHIPS.map((chip) => {
                const active = reviewStatusFilter === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setReviewStatusFilter(chip.key)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                      active
                        ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                        : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300"
                    )}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
              <Input
                value={reviewSearch}
                onChange={(e) => setReviewSearch(e.target.value)}
                placeholder="Search product, reviewer, or text..."
                className="h-9 pl-9 pr-8 text-xs"
              />
              {reviewSearch ? (
                <button
                  type="button"
                  onClick={() => setReviewSearch("")}
                  aria-label="Clear review search"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {filteredReviews.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white px-6 py-14 text-center text-sm text-zinc-500 shadow-sm">
              No product reviews match your filter.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredReviews.map((review) => {
                const product = productsById.get(review.productId);
                return (
                  <article
                    key={review.id}
                    className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <Link
                            href={product ? `/p/${product.slug}` : "/admin/products"}
                            className="font-semibold text-indigo-600 hover:underline"
                          >
                            {product?.name ?? review.productId}
                          </Link>
                          <span className="text-zinc-300">·</span>
                          <span className="font-medium text-zinc-800">
                            {review.authorName}
                          </span>
                          <span className="text-zinc-400">·</span>
                          <span className="text-zinc-500">
                            {formatDate(review.createdAt)}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 pt-0.5">
                          <div className="inline-flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star
                                key={s}
                                className={cn(
                                  "size-3.5",
                                  s <= review.rating
                                    ? "fill-amber-400 text-amber-400"
                                    : "fill-zinc-100 text-zinc-300"
                                )}
                              />
                            ))}
                          </div>
                          <h2 className="text-sm font-semibold text-zinc-900">
                            {review.title}
                          </h2>
                        </div>
                      </div>

                      <StatusBadge status={review.status} />
                    </div>

                    <p className="mt-2.5 text-sm text-zinc-700">
                      {review.body}
                    </p>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-3">
                      <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
                        <ThumbsUp className="size-3.5 text-zinc-400" />
                        <span className="font-mono">{review.helpfulCount}</span>{" "}
                        helpful votes
                      </span>

                      {canModerate ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={review.status === "approved"}
                            onClick={() =>
                              handleModerate(review.id, "approved")
                            }
                            className="border-emerald-200 bg-emerald-50 text-xs text-emerald-700 hover:bg-emerald-100"
                          >
                            <CheckCircle2 className="size-3" />
                            <span>Approve</span>
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={review.status === "flagged"}
                            onClick={() => handleModerate(review.id, "flagged")}
                            className="border-amber-200 bg-amber-50 text-xs text-amber-800 hover:bg-amber-100"
                          >
                            <Flag className="size-3" />
                            <span>Flag</span>
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={review.status === "rejected"}
                            onClick={() =>
                              handleModerate(review.id, "rejected")
                            }
                            className="border-rose-200 bg-rose-50 text-xs text-rose-700 hover:bg-rose-100"
                          >
                            <XCircle className="size-3" />
                            <span>Reject</span>
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* Tab 2: Product Q&A */}
        <TabsContent value="qa" className="space-y-4">
          <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-5 py-3.5 shadow-sm">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setUnansweredOnly(false)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium",
                  !unansweredOnly
                    ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                    : "border-zinc-200 bg-zinc-50 text-zinc-600"
                )}
              >
                All Questions ({questions.length})
              </button>
              <button
                type="button"
                onClick={() => setUnansweredOnly(true)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium",
                  unansweredOnly
                    ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                    : "border-zinc-200 bg-zinc-50 text-zinc-600"
                )}
              >
                Unanswered Only ({kpis.unansweredQuestions})
              </button>
            </div>
          </div>

          {filteredQuestions.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white px-6 py-14 text-center text-sm text-zinc-500 shadow-sm">
              No product questions match this filter.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredQuestions.map((q) => {
                const product = productsById.get(q.productId);
                return (
                  <div
                    key={q.id}
                    className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-xs">
                          <Link
                            href={product ? `/p/${product.slug}` : "/admin/products"}
                            className="font-semibold text-indigo-600 hover:underline"
                          >
                            {product?.name ?? q.productId}
                          </Link>
                          <span className="text-zinc-300">·</span>
                          <span className="text-zinc-600">
                            Asked by {q.authorName} on {formatDate(q.createdAt)}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-zinc-900">
                          &ldquo;{q.question}&rdquo;
                        </p>
                      </div>

                      {canModerate ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => handleRemoveQuestion(q.id)}
                          aria-label="Remove question"
                          className="text-zinc-400 hover:text-rose-600"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      ) : null}
                    </div>

                    {q.answers.length > 0 ? (
                      <div className="space-y-2 border-l-2 border-zinc-200 pl-4">
                        {q.answers.map((ans) => (
                          <div
                            key={ans.id}
                            className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-zinc-900">
                                {ans.authorName}
                              </span>
                              <Badge
                                variant="outline"
                                className={
                                  ans.authorRole === "staff"
                                    ? "border-indigo-200 bg-indigo-50 text-[10px] text-indigo-700"
                                    : "border-zinc-200 text-[10px] text-zinc-600"
                                }
                              >
                                {ans.authorRole === "staff"
                                  ? "Official Staff"
                                  : "Customer"}
                              </Badge>
                              <span className="text-zinc-400">
                                {formatDate(ans.createdAt)}
                              </span>
                            </div>
                            <p className="mt-1 text-zinc-700">{ans.body}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-amber-700">
                        Awaiting an official answer.
                      </p>
                    )}

                    {canModerate ? (
                      <div className="flex gap-2 pt-1">
                        <Input
                          value={answerDrafts[q.id] ?? ""}
                          onChange={(e) =>
                            setAnswerDrafts((prev) => ({
                              ...prev,
                              [q.id]: e.target.value,
                            }))
                          }
                          placeholder="Write an official ShopMate answer..."
                          className="h-9 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={!(answerDrafts[q.id] ?? "").trim()}
                          onClick={() => handlePostAnswer(q.id)}
                          className="h-9 shrink-0 bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                        >
                          <Send className="size-3.5" />
                          <span>Post Official Answer</span>
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

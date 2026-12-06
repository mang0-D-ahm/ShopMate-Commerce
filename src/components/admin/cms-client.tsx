"use client";

import {
  ArrowUpRight,
  Eye,
  FileText,
  HelpCircle,
  Image as ImageIcon,
  Pencil,
  Plus,
  Trash2,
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
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/auth-context";
import { slugifyValue } from "@/context/catalog-context";
import { useContent } from "@/context/content-context";
import { canEditCmsContent } from "@/lib/commerce-rules";
import { formatDate, formatStatusLabel } from "@/lib/format";
import type { Banner, CmsPage, FaqItem } from "@/types/commerce";

export function CmsManagerSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-10 w-80 rounded-lg" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

export function CmsManagerClient() {
  const { currentUser } = useAuth();
  const {
    cmsPages,
    banners,
    faqs,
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
  } = useContent();

  const canEdit = canEditCmsContent(currentUser?.staffRole);

  // CMS Page dialog state
  const [pageDialogOpen, setPageDialogOpen] = React.useState(false);
  const [editingPage, setEditingPage] = React.useState<CmsPage | null>(null);
  const [pageTitle, setPageTitle] = React.useState("");
  const [pageSlug, setPageSlug] = React.useState("");
  const [pageSlugTouched, setPageSlugTouched] = React.useState(false);
  const [pageSummary, setPageSummary] = React.useState("");
  const [pageBody, setPageBody] = React.useState("");
  const [pagePublished, setPagePublished] = React.useState(true);

  // Banner dialog state
  const [bannerDialogOpen, setBannerDialogOpen] = React.useState(false);
  const [editingBanner, setEditingBanner] = React.useState<Banner | null>(null);
  const [banTitle, setBanTitle] = React.useState("");
  const [banSubtitle, setBanSubtitle] = React.useState("");
  const [banCtaLabel, setBanCtaLabel] = React.useState("");
  const [banCtaHref, setBanCtaHref] = React.useState("");
  const [banImageUrl, setBanImageUrl] = React.useState("");
  const [banPlacement, setBanPlacement] =
    React.useState<Banner["placement"]>("promo_strip");
  const [banActive, setBanActive] = React.useState(true);

  // FAQ state
  const [faqCategoryFilter, setFaqCategoryFilter] = React.useState("all");
  const [faqDialogOpen, setFaqDialogOpen] = React.useState(false);
  const [editingFaq, setEditingFaq] = React.useState<FaqItem | null>(null);
  const [faqCategory, setFaqCategory] = React.useState("Orders");
  const [faqQuestion, setFaqQuestion] = React.useState("");
  const [faqAnswer, setFaqAnswer] = React.useState("");
  const [faqPublished, setFaqPublished] = React.useState(true);

  const faqCategories = React.useMemo(
    () =>
      Array.from(new Set(faqs.map((f) => f.category))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [faqs]
  );

  const filteredFaqs = React.useMemo(() => {
    if (faqCategoryFilter === "all") return faqs;
    return faqs.filter((f) => f.category === faqCategoryFilter);
  }, [faqs, faqCategoryFilter]);

  // Page handlers
  const openCreatePage = () => {
    setEditingPage(null);
    setPageTitle("");
    setPageSlug("");
    setPageSlugTouched(false);
    setPageSummary("");
    setPageBody("");
    setPagePublished(true);
    setPageDialogOpen(true);
  };

  const openEditPage = (page: CmsPage) => {
    setEditingPage(page);
    setPageTitle(page.title);
    setPageSlug(page.slug);
    setPageSlugTouched(true);
    setPageSummary(page.summary);
    setPageBody(page.body);
    setPagePublished(page.isPublished);
    setPageDialogOpen(true);
  };

  const handlePageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      title: pageTitle,
      slug: pageSlug,
      summary: pageSummary,
      body: pageBody,
      isPublished: pagePublished,
    };
    const res = editingPage
      ? await updateCmsPage(editingPage.id, payload)
      : await createCmsPage(payload);

    if (res.ok) {
      toast.success(
        editingPage
          ? `Updated CMS page "/pages/${res.data.slug}"`
          : `Created CMS page "/pages/${res.data.slug}"`
      );
      setPageDialogOpen(false);
    } else {
      toast.error(res.error);
    }
  };

  // Banner handlers
  const openCreateBanner = () => {
    setEditingBanner(null);
    setBanTitle("");
    setBanSubtitle("");
    setBanCtaLabel("Shop Now");
    setBanCtaHref("/search");
    setBanImageUrl("");
    setBanPlacement("promo_strip");
    setBanActive(true);
    setBannerDialogOpen(true);
  };

  const openEditBanner = (b: Banner) => {
    setEditingBanner(b);
    setBanTitle(b.title);
    setBanSubtitle(b.subtitle);
    setBanCtaLabel(b.ctaLabel);
    setBanCtaHref(b.ctaHref);
    setBanImageUrl(b.imageUrl);
    setBanPlacement(b.placement);
    setBanActive(b.isActive);
    setBannerDialogOpen(true);
  };

  const handleBannerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      title: banTitle,
      subtitle: banSubtitle,
      ctaLabel: banCtaLabel,
      ctaHref: banCtaHref,
      imageUrl: banImageUrl,
      placement: banPlacement,
      isActive: banActive,
    };
    const res = editingBanner
      ? await updateBanner(editingBanner.id, payload)
      : await createBanner(payload);

    if (res.ok) {
      toast.success(editingBanner ? "Banner updated" : "Banner created");
      setBannerDialogOpen(false);
    } else {
      toast.error(res.error);
    }
  };

  // FAQ handlers
  const openCreateFaq = () => {
    setEditingFaq(null);
    setFaqCategory("Orders");
    setFaqQuestion("");
    setFaqAnswer("");
    setFaqPublished(true);
    setFaqDialogOpen(true);
  };

  const openEditFaq = (f: FaqItem) => {
    setEditingFaq(f);
    setFaqCategory(f.category);
    setFaqQuestion(f.question);
    setFaqAnswer(f.answer);
    setFaqPublished(f.isPublished);
    setFaqDialogOpen(true);
  };

  const handleFaqSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      category: faqCategory,
      question: faqQuestion,
      answer: faqAnswer,
      isPublished: faqPublished,
    };
    const res = editingFaq
      ? await updateFaq(editingFaq.id, payload)
      : await createFaq(payload);

    if (res.ok) {
      toast.success(editingFaq ? "FAQ updated" : "FAQ added");
      setFaqDialogOpen(false);
    } else {
      toast.error(res.error);
    }
  };

  return (
    <div className="space-y-6">
      {!canEdit ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>Read-Only CMS View:</strong> Creating, editing, or
            publishing pages, banners, and FAQs requires Catalog, Store Manager,
            or Super Admin access.
          </span>
        </div>
      ) : null}

      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          CMS, Banners &amp; FAQ
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Manage policy &amp; editorial storefront pages, merchandising banners,
          and customer FAQ entries.
        </p>
      </div>

      <Tabs defaultValue="pages" className="space-y-6">
        <TabsList className="h-auto flex-wrap rounded-xl border border-zinc-200 bg-white p-1.5 shadow-sm">
          <TabsTrigger
            value="pages"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            CMS Pages ({cmsPages.length})
          </TabsTrigger>
          <TabsTrigger
            value="banners"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Promotional Banners ({banners.length})
          </TabsTrigger>
          <TabsTrigger
            value="faqs"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            FAQs ({faqs.length})
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: CMS Pages */}
        <TabsContent value="pages" className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-6 py-4">
              <div className="flex items-center gap-2">
                <FileText className="size-4 text-indigo-600" />
                <h2 className="text-base font-semibold text-zinc-900">
                  Editorial &amp; Policy Pages
                </h2>
              </div>
              {canEdit ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={openCreatePage}
                  className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                >
                  <Plus className="size-3.5" />
                  <span>New Page</span>
                </Button>
              ) : null}
            </div>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-zinc-200 bg-zinc-50/70 hover:bg-zinc-50/70">
                    <TableHead className="px-6 text-xs font-semibold text-zinc-600">
                      Page Title
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Slug
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Status
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Updated
                    </TableHead>
                    <TableHead className="px-6 text-right text-xs font-semibold text-zinc-600">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cmsPages.map((page) => (
                    <TableRow
                      key={page.id}
                      className="border-zinc-200 text-[13px]"
                    >
                      <TableCell className="px-6">
                        <p className="font-medium text-zinc-900">
                          {page.title}
                        </p>
                        <p className="max-w-md truncate text-xs text-zinc-500">
                          {page.summary}
                        </p>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-zinc-700">
                        /pages/{page.slug}
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          status={page.isPublished ? "active" : "draft"}
                          label={page.isPublished ? "Published" : "Draft"}
                        />
                      </TableCell>
                      <TableCell className="text-xs text-zinc-600">
                        {formatDate(page.updatedAt)}
                      </TableCell>
                      <TableCell className="px-6 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            asChild
                            variant="outline"
                            size="xs"
                            className="border-zinc-200 text-xs text-zinc-700"
                          >
                            <Link href={`/pages/${page.slug}`}>
                              <span>Preview</span>
                              <ArrowUpRight className="size-3" />
                            </Link>
                          </Button>
                          {canEdit ? (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                onClick={() => openEditPage(page)}
                                aria-label={`Edit ${page.title}`}
                                className="text-zinc-500 hover:text-indigo-600"
                              >
                                <Pencil className="size-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                onClick={async () => {
                                  const res = await deleteCmsPage(page.id);
                                  if (res.ok) {
                                    toast.info(`Deleted page "${page.title}"`);
                                  } else {
                                    toast.error(res.error);
                                  }
                                }}
                                aria-label={`Delete ${page.title}`}
                                className="text-zinc-400 hover:text-rose-600"
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        {/* Tab 2: Promotional Banners */}
        <TabsContent value="banners" className="space-y-4">
          <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-6 py-4 shadow-sm">
            <div className="flex items-center gap-2">
              <ImageIcon className="size-4 text-indigo-600" />
              <h2 className="text-base font-semibold text-zinc-900">
                Storefront Promotional Banners
              </h2>
            </div>
            {canEdit ? (
              <Button
                type="button"
                size="sm"
                onClick={openCreateBanner}
                className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
              >
                <Plus className="size-3.5" />
                <span>Add Banner</span>
              </Button>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {banners.map((banner) => (
              <div
                key={banner.id}
                className="flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm"
              >
                <div className="relative aspect-[16/7] w-full bg-zinc-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={banner.imageUrl}
                    alt={banner.title}
                    className="size-full object-cover"
                  />
                  <Badge className="absolute top-3 left-3 border border-zinc-200 bg-white/95 text-[11px] font-medium text-zinc-800 hover:bg-white">
                    {formatStatusLabel(banner.placement)}
                  </Badge>
                </div>

                <div className="flex flex-1 flex-col justify-between gap-4 p-5">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-zinc-900">
                      {banner.title}
                    </h3>
                    <p className="text-xs text-zinc-600">{banner.subtitle}</p>
                    <p className="pt-1 font-mono text-[11px] text-indigo-600">
                      CTA: &ldquo;{banner.ctaLabel}&rdquo; → {banner.ctaHref}
                    </p>
                  </div>

                  <div className="flex items-center justify-between border-t border-zinc-100 pt-3">
                    <div className="flex items-center gap-2">
                      <Switch
                        disabled={!canEdit}
                        checked={banner.isActive}
                        onCheckedChange={async () => {
                          const res = await toggleBannerActive(banner.id);
                          if (res.ok) {
                            toast.success(
                              `Banner ${res.data.isActive ? "activated" : "paused"}`
                            );
                          }
                        }}
                        aria-label={`Toggle ${banner.title} active`}
                      />
                      <span className="text-xs font-medium text-zinc-700">
                        {banner.isActive ? "Active" : "Paused"}
                      </span>
                    </div>

                    {canEdit ? (
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => openEditBanner(banner)}
                          className="border-zinc-200 text-xs"
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Delete banner ${banner.title}`}
                          onClick={async () => {
                            const res = await deleteBanner(banner.id);
                            if (res.ok) {
                              toast.info(`Deleted banner "${banner.title}"`);
                            } else {
                              toast.error(res.error);
                            }
                          }}
                          className="text-zinc-400 hover:text-rose-600"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        {/* Tab 3: FAQs */}
        <TabsContent value="faqs" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-6 py-4 shadow-sm">
            <div className="flex items-center gap-3">
              <HelpCircle className="size-4 text-indigo-600" />
              <Select
                value={faqCategoryFilter}
                onValueChange={setFaqCategoryFilter}
              >
                <SelectTrigger className="h-9 w-48 bg-white text-xs">
                  <SelectValue placeholder="All FAQ Categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {faqCategories.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {cat}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {canEdit ? (
              <Button
                type="button"
                size="sm"
                onClick={openCreateFaq}
                className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
              >
                <Plus className="size-3.5" />
                <span>Add FAQ</span>
              </Button>
            ) : null}
          </div>

          <div className="divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            {filteredFaqs.map((faq) => (
              <div
                key={faq.id}
                className="flex flex-wrap items-start justify-between gap-4 p-5"
              >
                <div className="max-w-3xl space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant="outline"
                      className="border-zinc-200 bg-zinc-50 text-[11px] font-medium text-zinc-700"
                    >
                      {faq.category}
                    </Badge>
                    <StatusBadge
                      status={faq.isPublished ? "active" : "draft"}
                      label={faq.isPublished ? "Published" : "Hidden"}
                    />
                  </div>
                  <h3 className="text-sm font-semibold text-zinc-900">
                    {faq.question}
                  </h3>
                  <p className="text-xs leading-relaxed text-zinc-600">
                    {faq.answer}
                  </p>
                </div>

                {canEdit ? (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Edit FAQ: ${faq.question}`}
                      onClick={() => openEditFaq(faq)}
                      className="text-zinc-500 hover:text-indigo-600"
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Delete FAQ: ${faq.question}`}
                      onClick={async () => {
                        const res = await deleteFaq(faq.id);
                        if (res.ok) {
                          toast.info("FAQ entry deleted");
                        } else {
                          toast.error(res.error);
                        }
                      }}
                      className="text-zinc-400 hover:text-rose-600"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      {/* CMS Page Dialog */}
      <Dialog open={pageDialogOpen} onOpenChange={setPageDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto p-6 sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              {editingPage ? "Edit CMS Page" : "Create CMS Page"}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Published pages appear immediately at{" "}
              <span className="font-mono">/pages/[slug]</span>.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handlePageSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Page Title <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={pageTitle}
                  onChange={(e) => {
                    setPageTitle(e.target.value);
                    if (!pageSlugTouched) {
                      setPageSlug(slugifyValue(e.target.value));
                    }
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Slug <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={pageSlug}
                  onChange={(e) => {
                    setPageSlugTouched(true);
                    setPageSlug(slugifyValue(e.target.value));
                  }}
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Summary
              </label>
              <Input
                value={pageSummary}
                onChange={(e) => setPageSummary(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Body Content
              </label>
              <textarea
                rows={6}
                value={pageBody}
                onChange={(e) => setPageBody(e.target.value)}
                className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3">
              <span className="text-xs font-medium text-zinc-800">
                Published on Storefront
              </span>
              <Switch
                checked={pagePublished}
                onCheckedChange={setPagePublished}
              />
            </div>

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPageDialogOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                {editingPage ? "Save Changes" : "Create Page"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Banner Dialog */}
      <Dialog open={bannerDialogOpen} onOpenChange={setBannerDialogOpen}>
        <DialogContent className="p-6 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              {editingBanner ? "Edit Banner" : "Add Promotional Banner"}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Configure hero, promotional strip, or category spotlight banners.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleBannerSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Headline <span className="text-rose-600">*</span>
              </label>
              <Input
                value={banTitle}
                onChange={(e) => setBanTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Subtitle
              </label>
              <Input
                value={banSubtitle}
                onChange={(e) => setBanSubtitle(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  CTA Label
                </label>
                <Input
                  value={banCtaLabel}
                  onChange={(e) => setBanCtaLabel(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Target URL <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={banCtaHref}
                  onChange={(e) => setBanCtaHref(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Placement
                </label>
                <Select
                  value={banPlacement}
                  onValueChange={(v) =>
                    setBanPlacement(v as Banner["placement"])
                  }
                >
                  <SelectTrigger className="w-full bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="hero">Hero Banner</SelectItem>
                    <SelectItem value="promo_strip">Promo Strip</SelectItem>
                    <SelectItem value="category_feature">
                      Category Feature
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Image URL
                </label>
                <Input
                  value={banImageUrl}
                  onChange={(e) => setBanImageUrl(e.target.value)}
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3">
              <span className="text-xs font-medium text-zinc-800">
                Active Banner
              </span>
              <Switch checked={banActive} onCheckedChange={setBanActive} />
            </div>

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setBannerDialogOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                {editingBanner ? "Save Changes" : "Create Banner"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* FAQ Dialog */}
      <Dialog open={faqDialogOpen} onOpenChange={setFaqDialogOpen}>
        <DialogContent className="p-6 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              {editingFaq ? "Edit FAQ" : "Add FAQ Entry"}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Manage help articles displayed on the customer FAQ page.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleFaqSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Category
              </label>
              <Input
                value={faqCategory}
                onChange={(e) => setFaqCategory(e.target.value)}
                placeholder="Orders, Shipping, Returns, Account..."
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Question <span className="text-rose-600">*</span>
              </label>
              <Input
                value={faqQuestion}
                onChange={(e) => setFaqQuestion(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Answer <span className="text-rose-600">*</span>
              </label>
              <textarea
                rows={4}
                value={faqAnswer}
                onChange={(e) => setFaqAnswer(e.target.value)}
                className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3">
              <span className="text-xs font-medium text-zinc-800">
                Published
              </span>
              <Switch
                checked={faqPublished}
                onCheckedChange={setFaqPublished}
              />
            </div>

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setFaqDialogOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                {editingFaq ? "Save Changes" : "Add FAQ"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

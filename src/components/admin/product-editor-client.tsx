"use client";

import { cn } from "cn";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Eye,
  ImagePlus,
  Plus,
  Star,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/auth-context";
import { slugifyValue, useCatalog } from "@/context/catalog-context";
import { canWriteCatalog } from "@/lib/commerce-rules";
import type {
  Product,
  ProductImage,
  ProductStatus,
} from "@/types/commerce";

interface SpecRow {
  id: string;
  key: string;
  value: string;
}

interface VariantOptionRow {
  id: string;
  key: string;
  value: string;
}

interface EditableVariant {
  id: string;
  sku: string;
  title: string;
  priceUsd: string;
  compareAtUsd: string;
  weightGrams: string;
  options: VariantOptionRow[];
  isDefault: boolean;
}

export function ProductEditorSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-20 w-full rounded-xl" />
      <Skeleton className="h-10 w-80 rounded-lg" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

function centsToUsdInput(cents?: number): string {
  if (typeof cents !== "number" || cents <= 0) return "";
  return (cents / 100).toFixed(2);
}

function usdInputToCents(raw: string): number {
  const num = Number(raw);
  if (!raw.trim() || Number.isNaN(num) || num < 0) return NaN;
  return Math.round(num * 100);
}

function buildInitialSpecs(product?: Product | null): SpecRow[] {
  if (!product) {
    return [{ id: "spec-1", key: "Material", value: "" }];
  }
  const entries = Object.entries(product.specs);
  if (entries.length === 0) return [];
  return entries.map(([key, value], idx) => ({
    id: `spec-${idx}-${key}`,
    key,
    value,
  }));
}

function buildInitialVariants(product?: Product | null): EditableVariant[] {
  if (!product || product.variants.length === 0) {
    return [
      {
        id: `var-new-${Date.now()}`,
        sku: "",
        title: "Default",
        priceUsd: "49.00",
        compareAtUsd: "",
        weightGrams: "500",
        options: [{ id: "opt-1", key: "Edition", value: "Standard" }],
        isDefault: true,
      },
    ];
  }

  return product.variants.map((v, vIdx) => ({
    id: v.id,
    sku: v.sku,
    title: v.title,
    priceUsd: centsToUsdInput(v.priceCents),
    compareAtUsd: centsToUsdInput(v.compareAtCents),
    weightGrams: String(v.weightGrams || 0),
    options: Object.entries(v.options ?? {}).map(([k, val], oIdx) => ({
      id: `opt-${vIdx}-${oIdx}`,
      key: k,
      value: val,
    })),
    isDefault: v.isDefault,
  }));
}

interface ProductEditorInnerProps {
  mode: "create" | "edit";
  existingProduct: Product | null;
}

function ProductEditorInner({
  mode,
  existingProduct,
}: ProductEditorInnerProps) {
  const router = useRouter();
  const { currentUser } = useAuth();
  const { categories, brands, allTags, createProduct, updateProduct } =
    useCatalog();

  const canWrite = canWriteCatalog(currentUser?.staffRole);

  const rootCategories = React.useMemo(
    () => categories.filter((c) => c.parentId === null),
    [categories]
  );

  const defaultCategoryId =
    categories.find((c) => c.parentId !== null)?.id ?? categories[0]?.id ?? "";
  const defaultBrandId = brands[0]?.id ?? "";

  const [name, setName] = React.useState(existingProduct?.name ?? "");
  const [slug, setSlug] = React.useState(existingProduct?.slug ?? "");
  const [slugTouched, setSlugTouched] = React.useState(mode === "edit");
  const [status, setStatus] = React.useState<ProductStatus>(
    existingProduct?.status ?? "draft"
  );
  const [categoryId, setCategoryId] = React.useState(
    existingProduct?.categoryId ?? defaultCategoryId
  );
  const [brandId, setBrandId] = React.useState(
    existingProduct?.brandId ?? defaultBrandId
  );
  const [shortDesc, setShortDesc] = React.useState(
    existingProduct?.shortDesc ?? ""
  );
  const [description, setDescription] = React.useState(
    existingProduct?.description ?? ""
  );
  const [tags, setTags] = React.useState<string[]>(
    existingProduct?.tags ?? []
  );
  const [tagInput, setTagInput] = React.useState("");
  const [isFeatured, setIsFeatured] = React.useState(
    Boolean(existingProduct?.isFeatured)
  );
  const [isBestSeller, setIsBestSeller] = React.useState(
    Boolean(existingProduct?.isBestSeller)
  );
  const [isNewArrival, setIsNewArrival] = React.useState(
    Boolean(existingProduct?.isNewArrival)
  );
  const [specs, setSpecs] = React.useState<SpecRow[]>(() =>
    buildInitialSpecs(existingProduct)
  );
  const [variants, setVariants] = React.useState<EditableVariant[]>(() =>
    buildInitialVariants(existingProduct)
  );
  const [images, setImages] = React.useState<ProductImage[]>(
    existingProduct?.images ?? []
  );

  const [mediaUrlInput, setMediaUrlInput] = React.useState("");
  const [mediaAltInput, setMediaAltInput] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleNameChange = (value: string) => {
    setName(value);
    if (!slugTouched) {
      setSlug(slugifyValue(value));
    }
    setFormError(null);
  };

  // Tag handlers
  const addTagChip = (raw: string) => {
    const clean = raw.trim().toLowerCase().replace(/\s+/g, "-");
    if (!clean) return;
    if (!tags.includes(clean)) {
      setTags((prev) => [...prev, clean]);
    }
    setTagInput("");
  };

  // Spec handlers
  const addSpecRow = () => {
    setSpecs((prev) => [
      ...prev,
      { id: `spec-${Date.now()}`, key: "", value: "" },
    ]);
  };

  // Variant handlers
  const addVariantRow = () => {
    setVariants((prev) => [
      ...prev,
      {
        id: `var-new-${Date.now()}-${prev.length + 1}`,
        sku: "",
        title: "",
        priceUsd: prev[0]?.priceUsd || "49.00",
        compareAtUsd: "",
        weightGrams: prev[0]?.weightGrams || "500",
        options: [{ id: `opt-${Date.now()}`, key: "Color", value: "" }],
        isDefault: false,
      },
    ]);
  };

  const removeVariantRow = (id: string) => {
    setVariants((prev) => {
      if (prev.length <= 1) return prev;
      const filtered = prev.filter((v) => v.id !== id);
      if (!filtered.some((v) => v.isDefault) && filtered[0]) {
        filtered[0] = { ...filtered[0], isDefault: true };
      }
      return filtered;
    });
  };

  const setDefaultVariant = (id: string) => {
    setVariants((prev) =>
      prev.map((v) => ({ ...v, isDefault: v.id === id }))
    );
  };

  // Media handlers (Simulated R2)
  const handleAddMediaUrl = () => {
    const cleanUrl = mediaUrlInput.trim();
    if (!cleanUrl) {
      toast.error("Enter an image URL first.");
      return;
    }
    const nextImg: ProductImage = {
      id: `img-r2-${Date.now()}`,
      url: cleanUrl,
      alt: mediaAltInput.trim() || name.trim() || "Product image",
      sortOrder: images.length + 1,
      isPrimary: images.length === 0,
    };
    setImages((prev) => [...prev, nextImg]);
    setMediaUrlInput("");
    setMediaAltInput("");
    toast.success("Image URL added to product gallery");
  };

  const handleLocalFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        const nextImg: ProductImage = {
          id: `img-r2-${Date.now()}`,
          url: reader.result,
          alt:
            mediaAltInput.trim() ||
            file.name.replace(/\.[^.]+$/, "") ||
            name.trim() ||
            "Product media",
          sortOrder: images.length + 1,
          isPrimary: images.length === 0,
        };
        setImages((prev) => [...prev, nextImg]);
        setMediaAltInput("");
        toast.success("Simulated R2 presigned upload complete", {
          description: `${file.name} attached to product gallery.`,
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const moveImage = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= images.length) return;
    setImages((prev) => {
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[targetIdx];
      copy[targetIdx] = temp;
      return copy.map((img, i) => ({ ...img, sortOrder: i + 1 }));
    });
  };

  const setPrimaryImage = (id: string) => {
    setImages((prev) =>
      prev.map((img) => ({ ...img, isPrimary: img.id === id }))
    );
  };

  const removeImage = (id: string) => {
    setImages((prev) => {
      const next = prev.filter((img) => img.id !== id);
      if (next.length > 0 && !next.some((img) => img.isPrimary)) {
        next[0] = { ...next[0], isPrimary: true };
      }
      return next.map((img, i) => ({ ...img, sortOrder: i + 1 }));
    });
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setFormError(null);

    if (!name.trim()) {
      setFormError("Product name is required.");
      toast.error("Product name is required.");
      return;
    }
    if (!shortDesc.trim()) {
      setFormError("Short description is required.");
      toast.error("Short description is required.");
      return;
    }

    const specsRecord: Record<string, string> = {};
    for (const row of specs) {
      const k = row.key.trim();
      const v = row.value.trim();
      if (k && v) {
        specsRecord[k] = v;
      }
    }

    const mappedVariants = [];
    for (const v of variants) {
      if (!v.sku.trim()) {
        const msg = "Every variant must have a non-empty SKU.";
        setFormError(msg);
        toast.error(msg);
        return;
      }
      if (!v.title.trim()) {
        const msg = `Variant ${v.sku.trim()} requires a title.`;
        setFormError(msg);
        toast.error(msg);
        return;
      }
      const priceCents = usdInputToCents(v.priceUsd);
      if (Number.isNaN(priceCents) || priceCents <= 0) {
        const msg = `Enter a valid USD price for variant ${v.sku.trim()}.`;
        setFormError(msg);
        toast.error(msg);
        return;
      }

      let compareAtCents: number | undefined;
      if (v.compareAtUsd.trim()) {
        const parsedCompare = usdInputToCents(v.compareAtUsd);
        if (Number.isNaN(parsedCompare) || parsedCompare <= 0) {
          const msg = `Enter a valid compare-at USD price for ${v.sku.trim()}.`;
          setFormError(msg);
          toast.error(msg);
          return;
        }
        compareAtCents = parsedCompare;
      }

      const optionsObj: Record<string, string> = {};
      for (const opt of v.options) {
        if (opt.key.trim() && opt.value.trim()) {
          optionsObj[opt.key.trim()] = opt.value.trim();
        }
      }

      mappedVariants.push({
        id: v.id,
        sku: v.sku.trim().toUpperCase(),
        title: v.title.trim(),
        priceCents,
        compareAtCents,
        weightGrams: Math.max(0, Math.round(Number(v.weightGrams) || 0)),
        options: optionsObj,
        isDefault: v.isDefault,
      });
    }

    const payload = {
      name,
      slug,
      categoryId,
      brandId,
      shortDesc,
      description,
      specs: specsRecord,
      status,
      tags,
      images,
      variants: mappedVariants,
      isFeatured,
      isBestSeller,
      isNewArrival,
    };

    if (mode === "create") {
      const res = await createProduct(payload);
      if (!res.ok) {
        setFormError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`Created "${res.data.name}"`);
      router.push(`/admin/products/${res.data.id}`);
      return;
    }

    if (existingProduct) {
      const res = await updateProduct(existingProduct.id, payload);
      if (!res.ok) {
        setFormError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`Saved changes to "${res.data.name}"`);
    }
  };

  return (
    <form onSubmit={handleSaveProduct} className="space-y-6">
      {/* Read-Only Role Banner */}
      {!canWrite ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>Read-Only View:</strong> Editing and saving products is
            disabled for your current staff role.
          </span>
        </div>
      ) : null}

      {/* Sticky Header Bar */}
      <div className="sticky top-14 z-20 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white/95 px-6 py-4 shadow-sm backdrop-blur-xs">
        <div className="min-w-0 space-y-1">
          <Link
            href="/admin/products"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-900"
          >
            <ArrowLeft className="size-3.5" />
            <span>Products</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="truncate text-xl font-semibold tracking-tight text-zinc-900">
              {mode === "create" ? "New Product" : name || "Edit Product"}
            </h1>
            <StatusBadge status={status} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {mode === "edit" &&
          existingProduct &&
          existingProduct.status === "active" ? (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="border-zinc-200 text-xs text-zinc-700"
            >
              <Link href={`/p/${existingProduct.slug}`}>
                <span>View in Storefront</span>
                <ArrowUpRight className="size-3.5" />
              </Link>
            </Button>
          ) : null}

          {canWrite ? (
            <Button
              type="submit"
              className="bg-indigo-600 text-white hover:bg-indigo-700"
            >
              Save Product
            </Button>
          ) : null}
        </div>
      </div>

      {formError ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
        >
          {formError}
        </div>
      ) : null}

      {/* Tabbed Editor */}
      <Tabs defaultValue="general" className="space-y-6">
        <TabsList className="h-auto flex-wrap rounded-xl border border-zinc-200 bg-white p-1.5 shadow-sm">
          <TabsTrigger
            value="general"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            General &amp; Specs
          </TabsTrigger>
          <TabsTrigger
            value="variants"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Variants &amp; Pricing ({variants.length})
          </TabsTrigger>
          <TabsTrigger
            value="media"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Media (R2) ({images.length})
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: General & Specs */}
        <TabsContent value="general" className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-8">
              <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
                <h2 className="text-base font-semibold text-zinc-900">
                  Core Product Details
                </h2>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700">
                      Product Name <span className="text-rose-600">*</span>
                    </label>
                    <Input
                      disabled={!canWrite}
                      value={name}
                      onChange={(e) => handleNameChange(e.target.value)}
                      placeholder="Hearthstone Precision Gooseneck Kettle"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700">
                      URL Slug <span className="text-rose-600">*</span>
                    </label>
                    <Input
                      disabled={!canWrite}
                      value={slug}
                      onChange={(e) => {
                        setSlugTouched(true);
                        setSlug(slugifyValue(e.target.value));
                      }}
                      placeholder="hearthstone-gooseneck-kettle"
                      className="font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-700">
                    Short Description <span className="text-rose-600">*</span>
                  </label>
                  <Input
                    disabled={!canWrite}
                    value={shortDesc}
                    onChange={(e) => setShortDesc(e.target.value)}
                    placeholder="Concise one-line summary for product cards and search snippets."
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-700">
                    Full Description
                  </label>
                  <textarea
                    disabled={!canWrite}
                    rows={5}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Detailed materials, dimensions, care instructions, and key benefits..."
                    className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 focus:outline-none disabled:bg-zinc-50"
                  />
                </div>
              </section>

              {/* Dynamic Specifications Key-Value Editor */}
              <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-zinc-900">
                      Specifications
                    </h2>
                    <p className="text-xs text-zinc-500">
                      Structured technical attributes displayed on the product
                      detail page.
                    </p>
                  </div>
                  {canWrite ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={addSpecRow}
                      className="border-zinc-200 text-xs"
                    >
                      <Plus className="size-3.5" />
                      <span>Add Spec</span>
                    </Button>
                  ) : null}
                </div>

                {specs.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-zinc-200 py-6 text-center text-xs text-zinc-500">
                    No specifications added yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {specs.map((row) => (
                      <div
                        key={row.id}
                        className="flex flex-col gap-2 sm:flex-row sm:items-center"
                      >
                        <Input
                          disabled={!canWrite}
                          value={row.key}
                          onChange={(e) =>
                            setSpecs((prev) =>
                              prev.map((s) =>
                                s.id === row.id
                                  ? { ...s, key: e.target.value }
                                  : s
                              )
                            )
                          }
                          placeholder="Attribute (e.g., Capacity)"
                          className="sm:w-1/3"
                        />
                        <Input
                          disabled={!canWrite}
                          value={row.value}
                          onChange={(e) =>
                            setSpecs((prev) =>
                              prev.map((s) =>
                                s.id === row.id
                                  ? { ...s, value: e.target.value }
                                  : s
                              )
                            )
                          }
                          placeholder="Value (e.g., 900 mL)"
                          className="flex-1"
                        />
                        {canWrite ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() =>
                              setSpecs((prev) =>
                                prev.filter((s) => s.id !== row.id)
                              )
                            }
                            aria-label="Remove specification"
                            className="text-zinc-400 hover:text-rose-600"
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Right Sidebar: Organization, Tags & Merchandising */}
            <div className="space-y-6 lg:col-span-4">
              <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
                <h2 className="text-base font-semibold text-zinc-900">
                  Organization
                </h2>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-700">
                    Publishing Status
                  </label>
                  <Select
                    disabled={!canWrite}
                    value={status}
                    onValueChange={(val) => setStatus(val as ProductStatus)}
                  >
                    <SelectTrigger className="w-full bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active (Visible)</SelectItem>
                      <SelectItem value="draft">Draft (Hidden)</SelectItem>
                      <SelectItem value="archived">Archived</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-700">
                    Category
                  </label>
                  <Select
                    disabled={!canWrite}
                    value={categoryId}
                    onValueChange={setCategoryId}
                  >
                    <SelectTrigger className="w-full bg-white">
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      {rootCategories.map((root) => {
                        const children = categories.filter(
                          (c) => c.parentId === root.id
                        );
                        return (
                          <SelectGroup key={root.id}>
                            <SelectLabel>{root.name}</SelectLabel>
                            <SelectItem value={root.id}>
                              {root.name} (Root)
                            </SelectItem>
                            {children.map((child) => (
                              <SelectItem key={child.id} value={child.id}>
                                ↳ {child.name}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-700">
                    Brand
                  </label>
                  <Select
                    disabled={!canWrite}
                    value={brandId}
                    onValueChange={setBrandId}
                  >
                    <SelectTrigger className="w-full bg-white">
                      <SelectValue placeholder="Select brand" />
                    </SelectTrigger>
                    <SelectContent>
                      {brands.map((brand) => (
                        <SelectItem key={brand.id} value={brand.id}>
                          {brand.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </section>

              {/* Tags */}
              <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
                <h2 className="text-base font-semibold text-zinc-900">Tags</h2>

                <div className="flex flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <Badge
                      key={tag}
                      variant="outline"
                      className="border-indigo-200 bg-indigo-50 text-xs text-indigo-700"
                    >
                      <span>{tag}</span>
                      {canWrite ? (
                        <button
                          type="button"
                          onClick={() =>
                            setTags((prev) => prev.filter((t) => t !== tag))
                          }
                          aria-label={`Remove tag ${tag}`}
                          className="ml-1 rounded-full hover:text-rose-600"
                        >
                          <X className="size-3" />
                        </button>
                      ) : null}
                    </Badge>
                  ))}
                  {tags.length === 0 ? (
                    <span className="text-xs text-zinc-400">
                      No tags assigned yet.
                    </span>
                  ) : null}
                </div>

                {canWrite ? (
                  <div className="space-y-2.5">
                    <div className="flex gap-2">
                      <Input
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addTagChip(tagInput);
                          }
                        }}
                        placeholder="Add tag (e.g., ceramic)"
                        className="h-8 text-xs"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => addTagChip(tagInput)}
                        className="h-8 border-zinc-200 text-xs"
                      >
                        Add
                      </Button>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {allTags
                        .filter((t) => !tags.includes(t))
                        .slice(0, 8)
                        .map((suggested) => (
                          <button
                            key={suggested}
                            type="button"
                            onClick={() => addTagChip(suggested)}
                            className="rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] text-zinc-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                          >
                            + {suggested}
                          </button>
                        ))}
                    </div>
                  </div>
                ) : null}
              </section>

              {/* Storefront Merchandising Flags */}
              <section className="space-y-3 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
                <h2 className="text-base font-semibold text-zinc-900">
                  Homepage Merchandising
                </h2>

                <label className="flex cursor-pointer items-center gap-2.5 text-sm text-zinc-700">
                  <input
                    type="checkbox"
                    disabled={!canWrite}
                    checked={isFeatured}
                    onChange={(e) => setIsFeatured(e.target.checked)}
                    className="size-4 accent-indigo-600"
                  />
                  <span>Featured Product</span>
                </label>

                <label className="flex cursor-pointer items-center gap-2.5 text-sm text-zinc-700">
                  <input
                    type="checkbox"
                    disabled={!canWrite}
                    checked={isBestSeller}
                    onChange={(e) => setIsBestSeller(e.target.checked)}
                    className="size-4 accent-indigo-600"
                  />
                  <span>Best Seller</span>
                </label>

                <label className="flex cursor-pointer items-center gap-2.5 text-sm text-zinc-700">
                  <input
                    type="checkbox"
                    disabled={!canWrite}
                    checked={isNewArrival}
                    onChange={(e) => setIsNewArrival(e.target.checked)}
                    className="size-4 accent-indigo-600"
                  />
                  <span>New Arrival</span>
                </label>
              </section>
            </div>
          </div>
        </TabsContent>

        {/* Tab 2: Variants & Pricing */}
        <TabsContent value="variants" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
            <div>
              <h2 className="text-base font-semibold text-zinc-900">
                Variants &amp; SKU Pricing
              </h2>
              <p className="text-xs text-zinc-500">
                All USD inputs are converted safely to integer cents (e.g.
                $165.00 → 16500¢). SKUs must remain unique catalog-wide.
              </p>
            </div>
            {canWrite ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addVariantRow}
                className="border-zinc-200 text-xs"
              >
                <Plus className="size-3.5" />
                <span>Add Variant</span>
              </Button>
            ) : null}
          </div>

          <div className="space-y-4">
            {variants.map((variant, idx) => (
              <div
                key={variant.id}
                className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs font-semibold text-zinc-500">
                      Variant #{idx + 1}
                    </span>
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-700">
                      <input
                        type="radio"
                        name="default-variant"
                        disabled={!canWrite}
                        checked={variant.isDefault}
                        onChange={() => setDefaultVariant(variant.id)}
                        className="accent-indigo-600"
                      />
                      <span>Default Variant</span>
                    </label>
                  </div>

                  {canWrite && variants.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeVariantRow(variant.id)}
                      className="h-8 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="size-3.5" />
                      <span>Remove</span>
                    </Button>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700">
                      SKU <span className="text-rose-600">*</span>
                    </label>
                    <Input
                      disabled={!canWrite}
                      value={variant.sku}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((v) =>
                            v.id === variant.id
                              ? { ...v, sku: e.target.value.toUpperCase() }
                              : v
                          )
                        )
                      }
                      placeholder="HRT-KTL-BLK"
                      className="font-mono text-xs uppercase"
                    />
                  </div>

                  <div className="space-y-1.5 lg:col-span-2">
                    <label className="text-xs font-medium text-zinc-700">
                      Variant Title <span className="text-rose-600">*</span>
                    </label>
                    <Input
                      disabled={!canWrite}
                      value={variant.title}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((v) =>
                            v.id === variant.id
                              ? { ...v, title: e.target.value }
                              : v
                          )
                        )
                      }
                      placeholder="Matte Black / Walnut"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700">
                      Price (USD) <span className="text-rose-600">*</span>
                    </label>
                    <Input
                      disabled={!canWrite}
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={variant.priceUsd}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((v) =>
                            v.id === variant.id
                              ? { ...v, priceUsd: e.target.value }
                              : v
                          )
                        )
                      }
                      className="font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700">
                      Compare-at (USD)
                    </label>
                    <Input
                      disabled={!canWrite}
                      type="number"
                      step="0.01"
                      min="0"
                      value={variant.compareAtUsd}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((v) =>
                            v.id === variant.id
                              ? { ...v, compareAtUsd: e.target.value }
                              : v
                          )
                        )
                      }
                      placeholder="Optional"
                      className="font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="space-y-1.5 lg:col-span-3">
                    <label className="text-xs font-medium text-zinc-700">
                      Weight (grams)
                    </label>
                    <Input
                      disabled={!canWrite}
                      type="number"
                      min="0"
                      value={variant.weightGrams}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((v) =>
                            v.id === variant.id
                              ? { ...v, weightGrams: e.target.value }
                              : v
                          )
                        )
                      }
                      className="font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-2 lg:col-span-9">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-zinc-700">
                        Variant Option Pairs (e.g., Color / Size)
                      </label>
                      {canWrite ? (
                        <button
                          type="button"
                          onClick={() =>
                            setVariants((prev) =>
                              prev.map((v) =>
                                v.id === variant.id
                                  ? {
                                      ...v,
                                      options: [
                                        ...v.options,
                                        {
                                          id: `opt-${Date.now()}`,
                                          key: "",
                                          value: "",
                                        },
                                      ],
                                    }
                                  : v
                              )
                            )
                          }
                          className="text-xs font-medium text-indigo-600 hover:underline"
                        >
                          + Add Option
                        </button>
                      ) : null}
                    </div>

                    <div className="space-y-2">
                      {variant.options.map((opt) => (
                        <div key={opt.id} className="flex items-center gap-2">
                          <Input
                            disabled={!canWrite}
                            value={opt.key}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((v) =>
                                  v.id === variant.id
                                    ? {
                                        ...v,
                                        options: v.options.map((o) =>
                                          o.id === opt.id
                                            ? { ...o, key: e.target.value }
                                            : o
                                        ),
                                      }
                                    : v
                                )
                              )
                            }
                            placeholder="Color"
                            className="h-8 w-36 text-xs"
                          />
                          <Input
                            disabled={!canWrite}
                            value={opt.value}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((v) =>
                                  v.id === variant.id
                                    ? {
                                        ...v,
                                        options: v.options.map((o) =>
                                          o.id === opt.id
                                            ? { ...o, value: e.target.value }
                                            : o
                                        ),
                                      }
                                    : v
                                )
                              )
                            }
                            placeholder="Matte Black"
                            className="h-8 flex-1 text-xs"
                          />
                          {canWrite ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label="Remove variant option"
                              onClick={() =>
                                setVariants((prev) =>
                                  prev.map((v) =>
                                    v.id === variant.id
                                      ? {
                                          ...v,
                                          options: v.options.filter(
                                            (o) => o.id !== opt.id
                                          ),
                                        }
                                      : v
                                  )
                                )
                              }
                              className="text-zinc-400 hover:text-rose-600"
                            >
                              <X className="size-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        {/* Tab 3: Media (Simulated R2 Presigned Upload) */}
        <TabsContent value="media" className="space-y-6">
          {canWrite ? (
            <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-600">
                  <CloudUpload className="size-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-zinc-900">
                    Add Media (Simulated R2 Upload)
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Attach product images via direct URL or select a local file
                    for simulated Cloudflare R2 presigned upload preview.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                <Input
                  value={mediaUrlInput}
                  onChange={(e) => setMediaUrlInput(e.target.value)}
                  placeholder="https://images.unsplash.com/..."
                  className="md:col-span-6"
                />
                <Input
                  value={mediaAltInput}
                  onChange={(e) => setMediaAltInput(e.target.value)}
                  placeholder="Alt text description (optional)"
                  className="md:col-span-4"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleAddMediaUrl}
                  className="border-zinc-200 md:col-span-2"
                >
                  <ImagePlus className="size-4" />
                  <span>Add URL</span>
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-zinc-300 bg-zinc-50/70 px-4 py-4">
                <div className="text-xs text-zinc-600">
                  Upload a local PNG, JPG, or WebP asset via simulated R2
                  presigned put URL.
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="border-zinc-200 bg-white text-xs"
                >
                  <CloudUpload className="size-3.5 text-indigo-600" />
                  <span>Select Local Image File</span>
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleLocalFileUpload}
                  className="hidden"
                />
              </div>
            </section>
          ) : null}

          {images.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white px-6 py-14 text-center text-sm text-zinc-500 shadow-sm">
              No media assets attached to this product yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {images.map((img, index) => (
                <div
                  key={img.id}
                  className="flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm"
                >
                  <div className="relative aspect-[4/3] w-full bg-zinc-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.url}
                      alt={img.alt || name}
                      className="size-full object-cover"
                    />
                    {img.isPrimary ? (
                      <Badge className="absolute top-3 left-3 border border-indigo-200 bg-indigo-600 text-[11px] text-white hover:bg-indigo-600">
                        <Star className="size-3 fill-white" />
                        <span>Primary</span>
                      </Badge>
                    ) : null}
                  </div>

                  <div className="space-y-3 p-4">
                    <Input
                      disabled={!canWrite}
                      value={img.alt}
                      onChange={(e) =>
                        setImages((prev) =>
                          prev.map((entry) =>
                            entry.id === img.id
                              ? { ...entry, alt: e.target.value }
                              : entry
                          )
                        )
                      }
                      placeholder="Image alt text"
                      className="h-8 text-xs"
                    />

                    {canWrite ? (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-xs"
                            disabled={index === 0}
                            onClick={() => moveImage(index, -1)}
                            aria-label="Move left"
                            className="border-zinc-200"
                          >
                            <ChevronLeft className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-xs"
                            disabled={index === images.length - 1}
                            onClick={() => moveImage(index, 1)}
                            aria-label="Move right"
                            className="border-zinc-200"
                          >
                            <ChevronRight className="size-3.5" />
                          </Button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            disabled={img.isPrimary}
                            onClick={() => setPrimaryImage(img.id)}
                            className={cn(
                              "border-zinc-200 text-xs",
                              img.isPrimary && "opacity-50"
                            )}
                          >
                            Set Primary
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => removeImage(img.id)}
                            aria-label="Remove image"
                            className="text-zinc-400 hover:text-rose-600"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </form>
  );
}

export function ProductEditorClient({
  mode,
  productId,
}: {
  mode: "create" | "edit";
  productId?: string;
}) {
  const { products } = useCatalog();

  const existingProduct = React.useMemo(() => {
    if (mode !== "edit" || !productId) return null;
    return (
      products.find(
        (p) =>
          p.id.toLowerCase() === productId.toLowerCase() ||
          p.slug.toLowerCase() === productId.toLowerCase()
      ) ?? null
    );
  }, [mode, productId, products]);

  if (mode === "edit" && !existingProduct) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-12 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-zinc-900">
          Product not found
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-zinc-600">
          We couldn&apos;t locate product{" "}
          <span className="font-mono font-semibold text-zinc-900">
            {productId}
          </span>{" "}
          in the catalog.
        </p>
        <Button
          asChild
          variant="outline"
          className="mt-6 border-zinc-200 text-zinc-700"
        >
          <Link href="/admin/products">
            <ArrowLeft className="size-4" />
            <span>Back to Products</span>
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <ProductEditorInner
      key={existingProduct?.id ?? "new-product"}
      mode={mode}
      existingProduct={existingProduct}
    />
  );
}

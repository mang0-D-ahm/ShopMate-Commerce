"use client";

import {
  ChevronDown,
  ChevronRight,
  Eye,
  FolderTree,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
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
import { slugifyValue, useCatalog } from "@/context/catalog-context";
import { canWriteCatalog } from "@/lib/commerce-rules";
import type { Brand, Category } from "@/types/commerce";

export function CatalogTaxonomySkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-10 w-80 rounded-lg" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

export function CatalogTaxonomyClient() {
  const { currentUser } = useAuth();
  const {
    products,
    categories,
    brands,
    allTags,
    createCategory,
    updateCategory,
    deleteCategory,
    createBrand,
    updateBrand,
    deleteBrand,
    addTag,
    renameTag,
    deleteTag,
  } = useCatalog();

  const canWrite = canWriteCatalog(currentUser?.staffRole);

  // Expanded root category IDs (all roots default expanded)
  const [collapsedRoots, setCollapsedRoots] = React.useState<Set<string>>(
    () => new Set()
  );

  // Category dialog state
  const [catDialogOpen, setCatDialogOpen] = React.useState(false);
  const [editingCategory, setEditingCategory] =
    React.useState<Category | null>(null);
  const [catName, setCatName] = React.useState("");
  const [catSlug, setCatSlug] = React.useState("");
  const [catSlugTouched, setCatSlugTouched] = React.useState(false);
  const [catParentId, setCatParentId] = React.useState<string>("none");
  const [catDescription, setCatDescription] = React.useState("");
  const [catImageUrl, setCatImageUrl] = React.useState("");

  // Brand tab & dialog state
  const [brandSearch, setBrandSearch] = React.useState("");
  const [brandDialogOpen, setBrandDialogOpen] = React.useState(false);
  const [editingBrand, setEditingBrand] = React.useState<Brand | null>(null);
  const [brandName, setBrandName] = React.useState("");
  const [brandSlug, setBrandSlug] = React.useState("");
  const [brandSlugTouched, setBrandSlugTouched] = React.useState(false);
  const [brandDescription, setBrandDescription] = React.useState("");
  const [brandWebsite, setBrandWebsite] = React.useState("");

  // Tag state
  const [newTagName, setNewTagName] = React.useState("");
  const [renameDialogTag, setRenameDialogTag] = React.useState<string | null>(
    null
  );
  const [renameTargetValue, setRenameTargetValue] = React.useState("");

  // Product counts
  const categoryProductCounts = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      map.set(p.categoryId, (map.get(p.categoryId) ?? 0) + 1);
    }
    return map;
  }, [products]);

  const brandProductCounts = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      map.set(p.brandId, (map.get(p.brandId) ?? 0) + 1);
    }
    return map;
  }, [products]);

  const tagProductCounts = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      for (const tag of p.tags) {
        const clean = tag.trim().toLowerCase();
        map.set(clean, (map.get(clean) ?? 0) + 1);
      }
    }
    return map;
  }, [products]);

  const rootCategories = React.useMemo(
    () =>
      categories
        .filter((c) => c.parentId === null)
        .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99)),
    [categories]
  );

  const filteredBrands = React.useMemo(() => {
    const q = brandSearch.trim().toLowerCase();
    return brands.filter((b) => {
      if (!q) return true;
      return `${b.name} ${b.slug}`.toLowerCase().includes(q);
    });
  }, [brands, brandSearch]);

  const toggleRootExpand = (rootId: string) => {
    setCollapsedRoots((prev) => {
      const next = new Set(prev);
      if (next.has(rootId)) next.delete(rootId);
      else next.add(rootId);
      return next;
    });
  };

  // Category modal handlers
  const openCreateCategory = (parentId: string | null = null) => {
    setEditingCategory(null);
    setCatName("");
    setCatSlug("");
    setCatSlugTouched(false);
    setCatParentId(parentId ?? "none");
    setCatDescription("");
    setCatImageUrl("");
    setCatDialogOpen(true);
  };

  const openEditCategory = (cat: Category) => {
    setEditingCategory(cat);
    setCatName(cat.name);
    setCatSlug(cat.slug);
    setCatSlugTouched(true);
    setCatParentId(cat.parentId ?? "none");
    setCatDescription(cat.description);
    setCatImageUrl(cat.imageUrl);
    setCatDialogOpen(true);
  };

  const handleCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name: catName,
      slug: catSlug,
      parentId: catParentId === "none" ? null : catParentId,
      description: catDescription,
      imageUrl: catImageUrl,
    };

    if (editingCategory) {
      const res = await updateCategory(editingCategory.id, payload);
      if (res.ok) {
        toast.success(`Updated category "${res.data.name}"`);
        setCatDialogOpen(false);
      } else {
        toast.error(res.error);
      }
      return;
    }

    const res = await createCategory(payload);
    if (res.ok) {
      toast.success(`Created category "${res.data.name}"`);
      setCatDialogOpen(false);
    } else {
      toast.error(res.error);
    }
  };

  const handleDeleteCategory = async (cat: Category) => {
    const res = await deleteCategory(cat.id);
    if (res.ok) {
      toast.success(`Deleted category "${cat.name}"`);
    } else {
      toast.error(res.error);
    }
  };

  // Brand modal handlers
  const openCreateBrand = () => {
    setEditingBrand(null);
    setBrandName("");
    setBrandSlug("");
    setBrandSlugTouched(false);
    setBrandDescription("");
    setBrandWebsite("");
    setBrandDialogOpen(true);
  };

  const openEditBrand = (brand: Brand) => {
    setEditingBrand(brand);
    setBrandName(brand.name);
    setBrandSlug(brand.slug);
    setBrandSlugTouched(true);
    setBrandDescription(brand.description ?? "");
    setBrandWebsite(brand.websiteUrl ?? "");
    setBrandDialogOpen(true);
  };

  const handleBrandSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name: brandName,
      slug: brandSlug,
      description: brandDescription,
      websiteUrl: brandWebsite,
    };

    if (editingBrand) {
      const res = await updateBrand(editingBrand.id, payload);
      if (res.ok) {
        toast.success(`Updated brand "${res.data.name}"`);
        setBrandDialogOpen(false);
      } else {
        toast.error(res.error);
      }
      return;
    }

    const res = await createBrand(payload);
    if (res.ok) {
      toast.success(`Created brand "${res.data.name}"`);
      setBrandDialogOpen(false);
    } else {
      toast.error(res.error);
    }
  };

  const handleDeleteBrand = async (brand: Brand) => {
    const res = await deleteBrand(brand.id);
    if (res.ok) {
      toast.success(`Deleted brand "${brand.name}"`);
    } else {
      toast.error(res.error);
    }
  };

  // Tag handlers
  const handleAddTagSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await addTag(newTagName);
    if (res.ok) {
      toast.success(`Added tag "${newTagName.trim().toLowerCase()}"`);
      setNewTagName("");
    } else {
      toast.error(res.error);
    }
  };

  const handleRenameTagSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameDialogTag) return;
    const res = await renameTag(renameDialogTag, renameTargetValue);
    if (res.ok) {
      toast.success(
        `Renamed tag "${renameDialogTag}" to "${renameTargetValue.trim().toLowerCase()}"`
      );
      setRenameDialogTag(null);
    } else {
      toast.error(res.error);
    }
  };

  const handleRemoveTag = async (tag: string) => {
    const res = await deleteTag(tag);
    if (res.ok) {
      toast.success(`Removed tag "${tag}" across catalog`);
    }
  };

  return (
    <div className="space-y-6">
      {!canWrite ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Eye className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>Read-Only Taxonomy View:</strong> Your current staff role
            can inspect categories, brands, and tags. Editing taxonomy requires
            Catalog, Store Manager, or Super Admin access.
          </span>
        </div>
      ) : null}

      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Categories, Brands &amp; Tags
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Manage your storefront category hierarchy, partner brands, and
          merchandising tags.
        </p>
      </div>

      <Tabs defaultValue="categories" className="space-y-6">
        <TabsList className="h-auto flex-wrap rounded-xl border border-zinc-200 bg-white p-1.5 shadow-sm">
          <TabsTrigger
            value="categories"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Categories ({categories.length})
          </TabsTrigger>
          <TabsTrigger
            value="brands"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Brands ({brands.length})
          </TabsTrigger>
          <TabsTrigger
            value="tags"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            Tags ({allTags.length})
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Categories Tree */}
        <TabsContent value="categories" className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-6 py-4">
              <div className="flex items-center gap-2">
                <FolderTree className="size-4 text-indigo-600" />
                <h2 className="text-base font-semibold text-zinc-900">
                  Category Hierarchy ({rootCategories.length} root categories)
                </h2>
              </div>
              {canWrite ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openCreateCategory(null)}
                  className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                >
                  <Plus className="size-3.5" />
                  <span>Add Category</span>
                </Button>
              ) : null}
            </div>

            <div className="divide-y divide-zinc-200">
              {rootCategories.map((root) => {
                const children = categories
                  .filter((c) => c.parentId === root.id)
                  .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
                const isExpanded = !collapsedRoots.has(root.id);
                const rootDirectCount = categoryProductCounts.get(root.id) ?? 0;

                return (
                  <div key={root.id} className="bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 hover:bg-zinc-50/70">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => toggleRootExpand(root.id)}
                          aria-label={
                            isExpanded
                              ? `Collapse ${root.name}`
                              : `Expand ${root.name}`
                          }
                          className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                        >
                          {isExpanded ? (
                            <ChevronDown className="size-4" />
                          ) : (
                            <ChevronRight className="size-4" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-zinc-900">
                              {root.name}
                            </span>
                            <span className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[11px] text-zinc-600">
                              {root.slug}
                            </span>
                            <Badge
                              variant="outline"
                              className="border-zinc-200 text-[11px] font-normal text-zinc-600"
                            >
                              {rootDirectCount} direct · {children.length} sub
                            </Badge>
                          </div>
                        </div>
                      </div>

                      {canWrite ? (
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => openCreateCategory(root.id)}
                            className="border-zinc-200 text-xs text-zinc-700"
                          >
                            <Plus className="size-3" />
                            <span>Add Subcategory</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => openEditCategory(root)}
                            aria-label={`Edit ${root.name}`}
                            className="text-zinc-500 hover:text-indigo-600"
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => handleDeleteCategory(root)}
                            aria-label={`Delete ${root.name}`}
                            className="text-zinc-400 hover:text-rose-600"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      ) : null}
                    </div>

                    {isExpanded && children.length > 0 ? (
                      <div className="divide-y divide-zinc-100 border-t border-zinc-100 bg-zinc-50/40">
                        {children.map((child) => {
                          const childCount =
                            categoryProductCounts.get(child.id) ?? 0;
                          return (
                            <div
                              key={child.id}
                              className="flex flex-wrap items-center justify-between gap-3 py-2.5 pr-6 pl-14 text-sm hover:bg-zinc-50"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-zinc-400">↳</span>
                                <span className="font-medium text-zinc-800">
                                  {child.name}
                                </span>
                                <span className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[11px] text-zinc-600">
                                  {child.slug}
                                </span>
                                <span className="text-xs text-zinc-500">
                                  ({childCount}{" "}
                                  {childCount === 1 ? "product" : "products"})
                                </span>
                              </div>

                              {canWrite ? (
                                <div className="flex items-center gap-1">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    onClick={() => openEditCategory(child)}
                                    aria-label={`Edit ${child.name}`}
                                    className="text-zinc-500 hover:text-indigo-600"
                                  >
                                    <Pencil className="size-3.5" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    onClick={() => handleDeleteCategory(child)}
                                    aria-label={`Delete ${child.name}`}
                                    className="text-zinc-400 hover:text-rose-600"
                                  >
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </TabsContent>

        {/* Tab 2: Brands Table */}
        <TabsContent value="brands" className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-6 py-4">
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
                <Input
                  value={brandSearch}
                  onChange={(e) => setBrandSearch(e.target.value)}
                  placeholder="Filter brands by name or slug..."
                  className="h-9 pl-9 pr-8 text-xs"
                />
                {brandSearch ? (
                  <button
                    type="button"
                    onClick={() => setBrandSearch("")}
                    aria-label="Clear brand search"
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>

              {canWrite ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={openCreateBrand}
                  className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                >
                  <Plus className="size-3.5" />
                  <span>Add Brand</span>
                </Button>
              ) : null}
            </div>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-zinc-200 bg-zinc-50/70 hover:bg-zinc-50/70">
                    <TableHead className="px-6 text-xs font-semibold text-zinc-600">
                      Brand
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Slug
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Products
                    </TableHead>
                    {canWrite ? (
                      <TableHead className="px-6 text-right text-xs font-semibold text-zinc-600">
                        Actions
                      </TableHead>
                    ) : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredBrands.map((brand) => {
                    const count = brandProductCounts.get(brand.id) ?? 0;
                    return (
                      <TableRow
                        key={brand.id}
                        className="border-zinc-200 text-sm"
                      >
                        <TableCell className="px-6 font-medium text-zinc-900">
                          <div>{brand.name}</div>
                          {brand.description ? (
                            <p className="max-w-md truncate text-xs font-normal text-zinc-500">
                              {brand.description}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-zinc-600">
                          {brand.slug}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-zinc-700">
                          {count}
                        </TableCell>
                        {canWrite ? (
                          <TableCell className="px-6 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                onClick={() => openEditBrand(brand)}
                                aria-label={`Edit ${brand.name}`}
                                className="text-zinc-500 hover:text-indigo-600"
                              >
                                <Pencil className="size-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                onClick={() => handleDeleteBrand(brand)}
                                aria-label={`Delete ${brand.name}`}
                                className="text-zinc-400 hover:text-rose-600"
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        {/* Tab 3: Tags */}
        <TabsContent value="tags" className="space-y-4">
          <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4">
              <div className="flex items-center gap-2">
                <Tag className="size-4 text-indigo-600" />
                <h2 className="text-base font-semibold text-zinc-900">
                  Catalog Tags ({allTags.length})
                </h2>
              </div>

              {canWrite ? (
                <form
                  onSubmit={handleAddTagSubmit}
                  className="flex w-full items-center gap-2 sm:w-auto"
                >
                  <Input
                    value={newTagName}
                    onChange={(e) => setNewTagName(e.target.value)}
                    placeholder="New tag name (e.g., matte-finish)"
                    className="h-9 w-full text-xs sm:w-56"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    className="h-9 shrink-0 bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                  >
                    <Plus className="size-3.5" />
                    <span>Add Tag</span>
                  </Button>
                </form>
              ) : null}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {allTags.map((tag) => {
                const count = tagProductCounts.get(tag) ?? 0;
                return (
                  <div
                    key={tag}
                    className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-xs font-semibold text-zinc-900">
                        #{tag}
                      </span>
                      <p className="text-[11px] text-zinc-500">
                        {count} {count === 1 ? "product" : "products"}
                      </p>
                    </div>

                    {canWrite ? (
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => {
                            setRenameDialogTag(tag);
                            setRenameTargetValue(tag);
                          }}
                          aria-label={`Rename tag ${tag}`}
                          className="text-zinc-500 hover:text-indigo-600"
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => handleRemoveTag(tag)}
                          aria-label={`Remove tag ${tag}`}
                          className="text-zinc-400 hover:text-rose-600"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* Category Create / Edit Dialog */}
      <Dialog open={catDialogOpen} onOpenChange={setCatDialogOpen}>
        <DialogContent className="p-6 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              {editingCategory ? "Edit Category" : "Add Category"}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Organize storefront browsing and search facets across root and
              nested subcategories.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCategorySubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Name <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={catName}
                  onChange={(e) => {
                    setCatName(e.target.value);
                    if (!catSlugTouched) {
                      setCatSlug(slugifyValue(e.target.value));
                    }
                  }}
                  placeholder="Coffee & Tea Gear"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Slug <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={catSlug}
                  onChange={(e) => {
                    setCatSlugTouched(true);
                    setCatSlug(slugifyValue(e.target.value));
                  }}
                  placeholder="coffee-tea-gear"
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Parent Category (Optional)
              </label>
              <Select value={catParentId} onValueChange={setCatParentId}>
                <SelectTrigger className="w-full bg-white">
                  <SelectValue placeholder="None (Root Category)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None (Root Category)</SelectItem>
                  {rootCategories
                    .filter((r) => r.id !== editingCategory?.id)
                    .map((root) => (
                      <SelectItem key={root.id} value={root.id}>
                        {root.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Description
              </label>
              <Input
                value={catDescription}
                onChange={(e) => setCatDescription(e.target.value)}
                placeholder="Short editorial description shown on category headers"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Image URL
              </label>
              <Input
                value={catImageUrl}
                onChange={(e) => setCatImageUrl(e.target.value)}
                placeholder="https://images.unsplash.com/..."
              />
            </div>

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCatDialogOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                {editingCategory ? "Save Changes" : "Create Category"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Brand Create / Edit Dialog */}
      <Dialog open={brandDialogOpen} onOpenChange={setBrandDialogOpen}>
        <DialogContent className="p-6 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              {editingBrand ? "Edit Brand" : "Add Brand"}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Manage partner studio and manufacturer records.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleBrandSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Brand Name <span className="text-rose-600">*</span>
              </label>
              <Input
                value={brandName}
                onChange={(e) => {
                  setBrandName(e.target.value);
                  if (!brandSlugTouched) {
                    setBrandSlug(slugifyValue(e.target.value));
                  }
                }}
                placeholder="Hearthstone Studio"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Slug <span className="text-rose-600">*</span>
              </label>
              <Input
                value={brandSlug}
                onChange={(e) => {
                  setBrandSlugTouched(true);
                  setBrandSlug(slugifyValue(e.target.value));
                }}
                placeholder="hearthstone"
                className="font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Description
              </label>
              <Input
                value={brandDescription}
                onChange={(e) => setBrandDescription(e.target.value)}
                placeholder="Brief brand overview"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Website URL
              </label>
              <Input
                value={brandWebsite}
                onChange={(e) => setBrandWebsite(e.target.value)}
                placeholder="https://example.com"
              />
            </div>

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setBrandDialogOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                {editingBrand ? "Save Changes" : "Create Brand"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Rename Tag Dialog */}
      <Dialog
        open={Boolean(renameDialogTag)}
        onOpenChange={(open) => {
          if (!open) setRenameDialogTag(null);
        }}
      >
        <DialogContent className="p-6 sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              Rename Tag
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Updates{" "}
              <span className="font-mono font-semibold text-zinc-800">
                #{renameDialogTag}
              </span>{" "}
              across all tagged products.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRenameTagSubmit} className="space-y-4">
            <Input
              value={renameTargetValue}
              onChange={(e) => setRenameTargetValue(e.target.value)}
              placeholder="new-tag-slug"
              className="font-mono text-xs"
            />
            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRenameDialogTag(null)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                Rename Tag
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

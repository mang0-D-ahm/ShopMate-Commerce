import { ChevronRight, FileText, HelpCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import * as React from "react";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { mockApi } from "@/lib/api-mock";
import { formatDate } from "@/lib/format";

interface CmsPageRouteProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  const pages = await mockApi.admin.getCmsPages();
  return pages.filter((p) => p.isPublished).map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({
  params,
}: CmsPageRouteProps): Promise<Metadata> {
  const { slug } = await params;
  const page = await mockApi.store.getCmsPage(slug);
  if (!page) {
    return { title: "Page Not Found | ShopMate Commerce" };
  }
  return {
    title: `${page.title} | ShopMate Commerce`,
    description: page.summary,
  };
}

function CmsPageSkeleton() {
  return (
    <div className="bg-zinc-50 pb-20">
      <div className="border-b border-zinc-200 bg-white py-4">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <Skeleton className="h-3.5 w-40" />
        </div>
      </div>
      <div className="mx-auto max-w-4xl space-y-6 px-4 pt-10 sm:px-6 lg:px-8">
        <div className="rounded-xl border border-zinc-200 bg-white p-8 shadow-sm">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="mt-3 h-4 w-48" />
          <Skeleton className="mt-6 h-4 w-full" />
          <Skeleton className="mt-2 h-4 w-5/6" />
          <Skeleton className="mt-2 h-4 w-4/5" />
        </div>
        <Skeleton className="h-16 w-full rounded-xl" />
      </div>
    </div>
  );
}

async function CmsPageContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [page, allPages] = await Promise.all([
    mockApi.store.getCmsPage(slug),
    mockApi.admin.getCmsPages(),
  ]);

  if (!page) {
    notFound();
  }

  const publishedPages = allPages.filter((p) => p.isPublished);

  return (
    <div className="bg-zinc-50 pb-20">
      {/* Breadcrumb */}
      <div className="border-b border-zinc-200 bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-1.5 text-xs font-medium text-zinc-500"
          >
            <Link href="/" className="transition-colors hover:text-zinc-900">
              Home
            </Link>
            <ChevronRight className="size-3.5 text-zinc-400" />
            <span className="text-zinc-900">{page.title}</span>
          </nav>
        </div>
      </div>

      {/* Editorial Content */}
      <section className="mx-auto max-w-4xl space-y-6 px-4 pt-8 sm:px-6 lg:px-8 lg:pt-12">
        <article className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-indigo-600 uppercase">
              <FileText className="size-3.5" />
              <span>ShopMate Information</span>
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-zinc-900">
              {page.title}
            </h1>
            <p className="text-xs text-zinc-500">
              Last updated {formatDate(page.updatedAt)}
            </p>
          </div>

          <Separator className="my-6" />

          <div className="space-y-5">
            <p className="text-base font-medium leading-relaxed text-zinc-800">
              {page.summary}
            </p>
            <p className="text-sm leading-7 text-zinc-600">{page.body}</p>
          </div>
        </article>

        {/* Quick Navigation Strip Across All Policies & FAQ */}
        <nav
          aria-label="Storefront policies and information"
          className="rounded-xl border border-zinc-200 bg-white p-5 shadow-xs"
        >
          <p className="mb-3 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
            More Information &amp; Policies
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {publishedPages.map((item) => {
              const active = item.slug === page.slug;
              return (
                <Link
                  key={item.id}
                  href={`/pages/${item.slug}`}
                  className={
                    active
                      ? "rounded-full border border-indigo-600 bg-indigo-50 px-3.5 py-1.5 text-xs font-semibold text-indigo-700"
                      : "rounded-full border border-zinc-200 bg-zinc-50 px-3.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-100"
                  }
                >
                  {item.title}
                </Link>
              );
            })}
            <Link
              href="/faq"
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-3.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600"
            >
              <HelpCircle className="size-3.5 text-indigo-600" />
              <span>FAQ</span>
            </Link>
          </div>
        </nav>
      </section>
    </div>
  );
}

export default function CmsPageRoute({ params }: CmsPageRouteProps) {
  return (
    <React.Suspense fallback={<CmsPageSkeleton />}>
      <CmsPageContent params={params} />
    </React.Suspense>
  );
}

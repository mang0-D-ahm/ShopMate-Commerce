import { ArrowRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { Category } from "@/types/commerce";

interface FeaturedCategoryItem extends Category {
  subcategoryCount: number;
}

interface FeaturedCategoriesProps {
  categories: FeaturedCategoryItem[];
}

export function FeaturedCategories({ categories }: FeaturedCategoriesProps) {
  return (
    <section className="bg-zinc-50 py-14 lg:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold tracking-wide text-indigo-600 uppercase">
              Departments
            </p>
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
              Shop by Category
            </h2>
          </div>

          <Link
            href="/search"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 transition-colors hover:text-indigo-700"
          >
            <span>Explore all categories</span>
            <ArrowRight className="size-4" />
          </Link>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-5 md:grid-cols-4">
          {categories.slice(0, 8).map((category) => (
            <Link
              key={category.id}
              href={`/c/${category.slug}`}
              className="group flex flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-zinc-300 hover:shadow-md"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-zinc-100">
                <Image
                  src={category.imageUrl}
                  alt={category.name}
                  fill
                  sizes="(max-width: 768px) 50vw, 25vw"
                  className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </div>
              <div className="flex flex-1 flex-col justify-between gap-1 p-4">
                <h3 className="text-sm font-semibold text-zinc-900 transition-colors group-hover:text-indigo-600">
                  {category.name}
                </h3>
                <p className="text-xs text-zinc-500">
                  {category.subcategoryCount > 0
                    ? `${category.subcategoryCount} collections`
                    : category.description}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

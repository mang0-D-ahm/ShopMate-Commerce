"use client";

import { cn } from "cn";
import { ImageOff } from "lucide-react";
import Image from "next/image";
import * as React from "react";
import type { ProductImage } from "@/types/commerce";

interface ProductGalleryProps {
  images: ProductImage[];
  productName: string;
  activeImageId?: string;
}

export function ProductGallery({
  images,
  productName,
  activeImageId,
}: ProductGalleryProps) {
  const sortedImages = React.useMemo(
    () => [...images].sort((a, b) => a.sortOrder - b.sortOrder),
    [images]
  );

  const defaultImage =
    sortedImages.find((img) => img.isPrimary) ?? sortedImages[0] ?? null;

  const [selectedState, setSelectedState] = React.useState<{
    syncKey: string | undefined;
    imageId: string | null;
  }>({
    syncKey: activeImageId,
    imageId: activeImageId ?? defaultImage?.id ?? null,
  });

  const resolvedImageId =
    selectedState.syncKey === activeImageId
      ? selectedState.imageId
      : (activeImageId ?? defaultImage?.id ?? null);

  const activeImage =
    sortedImages.find((img) => img.id === resolvedImageId) ?? defaultImage;

  return (
    <div className="space-y-4">
      <div className="group relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 shadow-xs">
        {activeImage ? (
          <Image
            key={activeImage.id}
            src={activeImage.url}
            alt={activeImage.alt || productName}
            fill
            priority
            sizes="(max-width: 1024px) 100vw, 58vw"
            className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-zinc-400">
            <ImageOff className="size-8" />
            <span className="text-xs">No image available</span>
          </div>
        )}
      </div>

      {sortedImages.length > 1 ? (
        <div
          role="listbox"
          aria-label="Product gallery thumbnails"
          className="flex items-center gap-3 overflow-x-auto pb-1"
        >
          {sortedImages.map((image) => {
            const isSelected = activeImage?.id === image.id;
            return (
              <button
                key={image.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() =>
                  setSelectedState({
                    syncKey: activeImageId,
                    imageId: image.id,
                  })
                }
                className={cn(
                  "relative size-20 shrink-0 overflow-hidden rounded-lg border bg-zinc-100 transition-all",
                  isSelected
                    ? "border-indigo-600 ring-2 ring-indigo-600 ring-offset-2"
                    : "border-zinc-200 opacity-75 hover:border-zinc-300 hover:opacity-100"
                )}
              >
                <Image
                  src={image.url}
                  alt={image.alt || `${productName} thumbnail`}
                  fill
                  sizes="80px"
                  className="object-cover"
                />
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

import Link from "next/link";
import { cn } from "cn";

interface BrandLogoProps {
  className?: string;
  href?: string;
}

export function BrandLogo({ className, href = "/" }: BrandLogoProps) {
  return (
    <Link
      href={href}
      className={cn(
        "group inline-flex items-center gap-2.5 text-zinc-900 transition-opacity hover:opacity-90",
        className
      )}
    >
      <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs transition-colors group-hover:bg-indigo-700">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-4"
          aria-hidden="true"
        >
          <path d="M6 8h12l-1 12H7L6 8Z" />
          <path d="M9 8V6a3 3 0 0 1 6 0v2" />
          <path d="M12 11v4" />
          <path d="M10 13h4" />
        </svg>
      </span>
      <span className="text-base font-semibold tracking-tight text-zinc-900">
        ShopMate
      </span>
    </Link>
  );
}

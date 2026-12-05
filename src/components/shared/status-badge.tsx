import { cn } from "cn";
import type * as React from "react";
import { Badge } from "@/components/ui/badge";
import {
  formatStatusLabel,
  getStatusBadgeClass,
  type SemanticStatusClass,
} from "@/lib/format";

const SEMANTIC_VARIANT_MAP: Record<
  SemanticStatusClass,
  "emerald" | "amber" | "rose" | "sky"
> = {
  "status-emerald": "emerald",
  "status-amber": "amber",
  "status-rose": "rose",
  "status-sky": "sky",
};

interface StatusBadgeProps {
  status: string;
  label?: string;
  icon?: React.ReactNode;
  className?: string;
}

export function StatusBadge({
  status,
  label,
  icon,
  className,
}: StatusBadgeProps) {
  const semanticClass = getStatusBadgeClass(status);
  const variant = SEMANTIC_VARIANT_MAP[semanticClass];

  return (
    <Badge
      variant={variant}
      className={cn(semanticClass, "font-medium", className)}
    >
      {icon}
      <span>{label ?? formatStatusLabel(status)}</span>
    </Badge>
  );
}

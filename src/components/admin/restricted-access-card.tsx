import { ArrowLeft, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { STAFF_ROLE_META } from "@/lib/commerce-rules";
import type { StaffRole } from "@/types/commerce";

interface RestrictedAccessCardProps {
  role?: StaffRole;
  areaName: string;
  title?: string;
  description?: string;
}

export function RestrictedAccessCard({
  role,
  areaName,
  title = "Access Restricted for Your Role",
  description,
}: RestrictedAccessCardProps) {
  const roleLabel = role ? STAFF_ROLE_META[role]?.label ?? role : "Current";

  return (
    <div className="mx-auto max-w-lg rounded-xl border border-zinc-200 bg-white p-10 text-center shadow-sm">
      <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-700">
        <ShieldAlert className="size-5" />
      </div>
      <h1 className="mt-4 text-xl font-semibold text-zinc-900">{title}</h1>
      <p className="mt-2 text-sm text-zinc-600">
        {description ?? (
          <>
            Your active staff role (<strong>{roleLabel}</strong>) does not have
            permission to view or manage <strong>{areaName}</strong> records.
          </>
        )}
      </p>
      <Button
        asChild
        variant="outline"
        className="mt-6 border-zinc-200 text-zinc-700"
      >
        <Link href="/admin">
          <ArrowLeft className="size-4" />
          <span>Back to Operations Dashboard</span>
        </Link>
      </Button>
    </div>
  );
}

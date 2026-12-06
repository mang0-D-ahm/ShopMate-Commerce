import * as React from "react";
import {
  AccountShell,
  AccountShellSkeleton,
} from "@/components/account/account-shell";

export const instant = false;

export default function AccountLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <React.Suspense fallback={<AccountShellSkeleton />}>
      <AccountShell>{children}</AccountShell>
    </React.Suspense>
  );
}

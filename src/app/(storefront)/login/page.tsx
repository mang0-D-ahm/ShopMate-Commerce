import type { Metadata } from "next";
import * as React from "react";
import {
  LoginClient,
  LoginSkeleton,
} from "@/components/storefront/login-client";

export const metadata: Metadata = {
  title: "Sign In | ShopMate Commerce",
  description: "Sign in to your ShopMate Commerce customer account.",
};

export default function LoginPage() {
  return (
    <section className="flex min-h-[calc(100vh-4rem)] items-center justify-center bg-zinc-50 px-4 py-12">
      <React.Suspense fallback={<LoginSkeleton />}>
        <LoginClient />
      </React.Suspense>
    </section>
  );
}

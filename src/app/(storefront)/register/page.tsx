"use client";

import { cn } from "cn";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/context/auth-context";

export default function RegisterPage() {
  const router = useRouter();
  const { registerCustomer } = useAuth();

  const [firstName, setFirstName] = React.useState("");
  const [lastName, setLastName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [acceptedTerms, setAcceptedTerms] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const hasMinLength = password.length >= 12;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError(null);

    if (!firstName.trim() || !lastName.trim()) {
      setError("First name and last name are required.");
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    if (!hasMinLength) {
      setError("Password must be at least 12 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (!acceptedTerms) {
      setError("Please accept the Terms of Service and Privacy Policy.");
      return;
    }

    setIsSubmitting(true);
    const result = await registerCustomer({
      firstName,
      lastName,
      email,
      password,
    });
    if (!result.ok) {
      setIsSubmitting(false);
      setError(result.error);
      return;
    }

    toast.success(`Welcome to ShopMate, ${result.user.fullName}!`, {
      description: "Your customer account is active.",
    });
    setIsSubmitting(false);
    router.push("/account");
  };

  return (
    <section className="flex min-h-[calc(100vh-4rem)] items-center justify-center bg-zinc-50 px-4 py-12">
      <div className="mx-auto w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 shadow-sm">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-indigo-600 uppercase">
            <UserPlus className="size-3.5" />
            <span>Create Account</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Join ShopMate Commerce
          </h1>
          <p className="text-sm text-zinc-600">
            Save addresses, track deliveries, and manage 30-day returns.
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="reg-first-name"
                className="text-xs font-medium text-zinc-700"
              >
                First Name
              </label>
              <Input
                id="reg-first-name"
                type="text"
                autoComplete="given-name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Clara"
                className="h-10 bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reg-last-name"
                className="text-xs font-medium text-zinc-700"
              >
                Last Name
              </label>
              <Input
                id="reg-last-name"
                type="text"
                autoComplete="family-name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Vance"
                className="h-10 bg-white"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="reg-email"
              className="text-xs font-medium text-zinc-700"
            >
              Email Address
            </label>
            <Input
              id="reg-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="h-10 bg-white"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="reg-password"
              className="text-xs font-medium text-zinc-700"
            >
              Password
            </label>
            <div className="relative">
              <Input
                id="reg-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 12 characters"
                className="h-10 bg-white pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-zinc-400 transition-colors hover:text-zinc-700"
              >
                {showPassword ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </div>
            <div className="flex items-center gap-1.5 pt-0.5 text-xs">
              <span
                className={cn(
                  "flex size-4 items-center justify-center rounded-full border transition-colors",
                  hasMinLength
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-zinc-300 bg-zinc-50 text-transparent"
                )}
              >
                <Check className="size-2.5" />
              </span>
              <span
                className={cn(
                  hasMinLength ? "font-medium text-emerald-700" : "text-zinc-500"
                )}
              >
                12+ characters ({password.length}/12)
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="reg-confirm-password"
              className="text-xs font-medium text-zinc-700"
            >
              Confirm Password
            </label>
            <Input
              id="reg-confirm-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
              className="h-10 bg-white"
            />
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-xs text-zinc-600">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="mt-0.5 size-4 rounded border-zinc-300 accent-indigo-600"
            />
            <span>
              I agree to the{" "}
              <Link
                href="/pages/terms"
                className="font-medium text-indigo-600 hover:underline"
              >
                Terms of Service
              </Link>{" "}
              and{" "}
              <Link
                href="/pages/privacy"
                className="font-medium text-indigo-600 hover:underline"
              >
                Privacy Policy
              </Link>
              .
            </span>
          </label>

          <Button
            type="submit"
            size="lg"
            className="h-10 w-full bg-indigo-600 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <span>Create Account</span>
            <ArrowRight className="size-4" />
          </Button>
        </form>

        <Separator className="my-6" />

        <p className="text-center text-xs text-zinc-600">
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-semibold text-indigo-600 hover:text-indigo-700"
          >
            Sign in
          </Link>
        </p>
      </div>
    </section>
  );
}

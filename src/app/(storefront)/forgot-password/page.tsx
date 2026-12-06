"use client";

import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Mail,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiPost, getErrorMessage, IS_API_MODE } from "@/lib/api-client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState("");
  const [submittedEmail, setSubmittedEmail] = React.useState<string | null>(
    null
  );
  const [devToken, setDevToken] = React.useState<string | null>(null);
  const [newPassword, setNewPassword] = React.useState("");
  const [resetDone, setResetDone] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError(null);
    const clean = email.trim();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (IS_API_MODE) {
      setIsSubmitting(true);
      try {
        const res = await apiPost<{ ok: boolean; message: string; devToken?: string | null }>(
          "/v1/auth/customer/forgot-password",
          { email: clean },
          { realm: "customer", skipRefresh: true }
        );
        setDevToken(res.devToken ?? null);
        setSubmittedEmail(clean);
      } catch (err) {
        setError(getErrorMessage(err, "Unable to initiate password reset."));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }
    setSubmittedEmail(clean);
  };

  const handleCompleteReset = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!devToken || newPassword.length < 12) {
      setError("Password must be at least 12 characters long.");
      return;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      await apiPost(
        "/v1/auth/customer/reset-password",
        { token: devToken, newPassword },
        { realm: "customer", skipRefresh: true }
      );
      setResetDone(true);
      toast.success("Password updated. You can now sign in.");
    } catch (err) {
      setError(getErrorMessage(err, "Unable to reset password."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="flex min-h-[calc(100vh-4rem)] items-center justify-center bg-zinc-50 px-4 py-12">
      <div className="mx-auto w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 shadow-sm">
        {submittedEmail ? (
          <div className="space-y-4 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
              <CheckCircle2 className="size-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl font-semibold text-zinc-900">
                {resetDone
                  ? "Password Updated"
                  : IS_API_MODE
                    ? "Check your inbox"
                    : "Check your inbox (Simulated)"}
              </h1>
              <p className="text-sm text-zinc-600">
                {resetDone ? (
                  "Your password has been updated cleanly."
                ) : (
                  <>
                    If an account exists for{" "}
                    <strong className="font-medium text-zinc-900">
                      {submittedEmail}
                    </strong>
                    , we have {IS_API_MODE ? "dispatched" : "simulated sending"} a
                    password reset link.
                  </>
                )}
              </p>
            </div>
            {IS_API_MODE && devToken && !resetDone ? (
              <form
                onSubmit={handleCompleteReset}
                className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-left"
              >
                <p className="text-xs font-medium text-zinc-700">
                  Development reset token generated. Complete reset below:
                </p>
                {error ? (
                  <p className="text-xs text-rose-700">{error}</p>
                ) : null}
                <Input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (12+ characters)"
                  className="h-9 bg-white"
                />
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="h-9 w-full bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                >
                  {isSubmitting ? "Updating..." : "Set New Password"}
                </Button>
              </form>
            ) : null}
            <div className="pt-2">
              <Button
                asChild
                className="h-10 w-full bg-indigo-600 text-white hover:bg-indigo-700"
              >
                <Link href="/login">Return to Sign In</Link>
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-indigo-600 uppercase">
                <KeyRound className="size-3.5" />
                <span>Password Recovery</span>
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
                Reset your password
              </h1>
              <p className="text-sm text-zinc-600">
                Enter your email address and we&apos;ll send reset instructions.
              </p>
            </div>

            <form
              onSubmit={handleSubmit}
              noValidate
              className="mt-6 space-y-4"
            >
              {error ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                  <span>{error}</span>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <label
                  htmlFor="forgot-email"
                  className="text-xs font-medium text-zinc-700"
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
                  <Input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="customer@example.com"
                    className="h-10 bg-white pl-9"
                  />
                </div>
              </div>

              <Button
                type="submit"
                size="lg"
                className="h-10 w-full bg-indigo-600 text-sm font-medium text-white hover:bg-indigo-700"
              >
                Send Reset Link
              </Button>
            </form>

            <div className="mt-6 text-center">
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 transition-colors hover:text-zinc-900"
              >
                <ArrowLeft className="size-3.5" />
                <span>Back to Sign In</span>
              </Link>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

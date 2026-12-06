"use client";

import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { useAuth, type StaffMfaChallenge } from "@/context/auth-context";
import { DEMO_CREDENTIALS } from "@/data/mock-db";
import { IS_API_MODE } from "@/lib/api-client";
import type { UserProfile } from "@/types/commerce";

export default function AdminLoginPage() {
  const router = useRouter();
  const { validateStaffCredentials, loginStaff } = useAuth();

  const [step, setStep] = React.useState<"credentials" | "mfa">("credentials");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [mfaCode, setMfaCode] = React.useState("");
  const [mfaChallenge, setMfaChallenge] = React.useState<StaffMfaChallenge | null>(
    null
  );
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [verifiedStaff, setVerifiedStaff] = React.useState<UserProfile | null>(
    null
  );
  const [error, setError] = React.useState<string | null>(null);

  const handleDemoFill = () => {
    setEmail(DEMO_CREDENTIALS.staff.email);
    setPassword(DEMO_CREDENTIALS.staff.password);
    setError(null);
    toast.info("Super Admin demo credentials filled");
  };

  const handleCredentialsSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError(null);

    setIsSubmitting(true);
    const check = await validateStaffCredentials(email, password);
    setIsSubmitting(false);
    if (!check.ok) {
      setError(check.error);
      return;
    }

    setVerifiedStaff(check.user);
    setMfaChallenge(check.mfaChallenge ?? null);
    setStep("mfa");
  };

  const handleMfaSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError(null);

    setIsSubmitting(true);
    const result = await loginStaff(email, password, mfaCode);
    setIsSubmitting(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    toast.success(`Signed in as ${result.user.fullName}`, {
      description: `Role: ${result.user.staffRole ?? "staff"}`,
    });
    router.push("/admin");
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-12">
      <div className="mb-6 w-full max-w-md">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 transition-colors hover:text-zinc-900"
        >
          <ArrowLeft className="size-3.5" />
          <span>Back to Storefront</span>
        </Link>
      </div>

      <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 shadow-sm">
        <div className="space-y-2">
          <Badge
            variant="outline"
            className="border-indigo-200 bg-indigo-50 text-[11px] font-semibold text-indigo-700"
          >
            <ShieldCheck className="size-3" />
            <span>ShopMate Admin</span>
          </Badge>

          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            {step === "credentials"
              ? "Staff Portal Sign In"
              : "Two-Factor Verification"}
          </h1>
          <p className="text-sm text-zinc-600">
            {step === "credentials"
              ? "Restricted operations workspace for authorized ShopMate staff."
              : `Enter your 6-digit TOTP authenticator code for ${verifiedStaff?.email ?? email}.`}
          </p>
        </div>

        {error ? (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        ) : null}

        {step === "credentials" ? (
          <form
            onSubmit={handleCredentialsSubmit}
            noValidate
            className="mt-6 space-y-4"
          >
            <div className="space-y-1.5">
              <label
                htmlFor="admin-email"
                className="text-xs font-medium text-zinc-700"
              >
                Staff Email
              </label>
              <Input
                id="admin-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="superadmin@example.com"
                className="h-10 bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-password"
                className="text-xs font-medium text-zinc-700"
              >
                Password
              </label>
              <div className="relative">
                <Input
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter staff password"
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
            </div>

            <Button
              type="submit"
              size="lg"
              disabled={isSubmitting}
              className="h-10 w-full bg-indigo-600 text-sm font-medium text-white hover:bg-indigo-700"
            >
              <span>{isSubmitting ? "Verifying..." : "Continue to MFA"}</span>
              <ArrowRight className="size-4" />
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDemoFill}
              className="w-full border-zinc-200 text-xs text-zinc-700 hover:bg-zinc-50"
            >
              <Sparkles className="size-3.5 text-indigo-600" />
              <span>Fill Super Admin Demo (superadmin@example.com)</span>
            </Button>
          </form>
        ) : (
          <form onSubmit={handleMfaSubmit} noValidate className="mt-6 space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="admin-mfa"
                className="text-xs font-medium text-zinc-700"
              >
                6-Digit Authenticator Code
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
                <Input
                  id="admin-mfa"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  autoFocus
                  value={mfaCode}
                  onChange={(e) => {
                    setMfaCode(e.target.value.replace(/[^\d]/g, "").slice(0, 6));
                    if (error) setError(null);
                  }}
                  placeholder="123456"
                  className="h-11 bg-white pl-9 font-mono text-base tracking-[0.35em]"
                />
              </div>
              {IS_API_MODE ? (
                <div className="space-y-1.5 text-[11px] text-zinc-500">
                  <p>
                    Enter the 6-digit TOTP code from your authenticator app
                    (development bypass{" "}
                    <span className="font-mono font-semibold text-zinc-700">
                      123456
                    </span>{" "}
                    if enabled on server).
                  </p>
                  {mfaChallenge?.mfaSetupRequired && mfaChallenge.otpauthUri ? (
                    <div className="rounded-md border border-indigo-200 bg-indigo-50 p-2 font-mono text-[10px] break-all text-indigo-800">
                      First-time MFA setup URI: {mfaChallenge.otpauthUri}
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="text-[11px] text-zinc-500">
                  Simulated TOTP mode: enter any 6 digits (e.g.,{" "}
                  <span className="font-mono font-semibold text-zinc-700">
                    123456
                  </span>
                  ) to verify your staff session.
                </p>
              )}
            </div>

            <div className="flex gap-2.5">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setStep("credentials");
                  setMfaCode("");
                  setError(null);
                }}
                className="h-10 border-zinc-200"
              >
                Back
              </Button>
              <Button
                type="submit"
                size="lg"
                disabled={isSubmitting}
                className="h-10 flex-1 bg-indigo-600 text-sm font-medium text-white hover:bg-indigo-700"
              >
                <Lock className="size-4" />
                <span>{isSubmitting ? "Signing In..." : "Verify & Sign In"}</span>
              </Button>
            </div>
          </form>
        )}

        <Separator className="my-6" />

        <p className="text-center text-xs text-zinc-500">
          Looking for customer orders?{" "}
          <Link
            href="/login"
            className="font-medium text-indigo-600 hover:text-indigo-700"
          >
            Customer Sign In →
          </Link>
        </p>
      </div>
    </main>
  );
}

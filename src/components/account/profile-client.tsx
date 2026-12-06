"use client";

import { cn } from "cn";
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Monitor,
  Shield,
  ShieldCheck,
  User,
} from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/auth-context";
import { useOrders } from "@/context/orders-context";
import { useReturns } from "@/context/returns-context";
import { useTickets } from "@/context/tickets-context";
import { PRODUCTS } from "@/data/mock-db";
import { useAddresses } from "@/hooks/use-addresses";
import { apiGet, getErrorMessage, IS_API_MODE } from "@/lib/api-client";
import {
  type NotificationCategoryKey,
  type NotificationChannel,
  useNotificationPrefs,
} from "@/hooks/use-notification-prefs";
import { useReviews } from "@/hooks/use-reviews";
import { useWishlist } from "@/hooks/use-wishlist";
import { formatDate } from "@/lib/format";

function splitFullName(fullName: string): {
  firstName: string;
  lastName: string;
} {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return { firstName: "", lastName: "" };
  }
  if (parts.length === 1) {
    return { firstName: parts[0], lastName: "" };
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(" "),
  };
}

export function ProfileSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="mt-2 h-4 w-96" />
      </div>
      <Skeleton className="h-10 w-80 rounded-lg" />
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}

export function ProfileClient() {
  const router = useRouter();
  const { currentUser, updateProfile, changePassword, deleteAccount, logout } =
    useAuth();
  const { getCustomerOrders } = useOrders();
  const { getCustomerReturns } = useReturns();
  const { getCustomerTickets } = useTickets();
  const { addresses } = useAddresses();
  const { reviews } = useReviews();
  const { wishlistIds } = useWishlist();
  const { preferences, categories, setPreference } = useNotificationPrefs();

  const initialName = React.useMemo(
    () => splitFullName(currentUser?.fullName ?? ""),
    [currentUser?.fullName]
  );

  // Tab 1: Personal Information state
  const [firstName, setFirstName] = React.useState(initialName.firstName);
  const [lastName, setLastName] = React.useState(initialName.lastName);
  const [phone, setPhone] = React.useState(currentUser?.phone ?? "");
  const [profileErrors, setProfileErrors] = React.useState<{
    firstName?: string;
    lastName?: string;
    phone?: string;
  }>({});

  // Tab 1: Password & Security state
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPasswords, setShowPasswords] = React.useState(false);
  const [passwordError, setPasswordError] = React.useState("");

  // Tab 3: Privacy & Data state
  const [lastExportTimestamp, setLastExportTimestamp] = React.useState<
    string | null
  >(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = React.useState("");

  if (!currentUser) return null;

  const hasSavedPhone = Boolean(currentUser.phone?.trim());
  const meetsLengthRule = newPassword.length >= 12;
  const differsFromCurrent =
    newPassword.length > 0 && newPassword !== currentPassword;
  const matchesConfirm =
    confirmPassword.length > 0 && newPassword === confirmPassword;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: { firstName?: string; lastName?: string; phone?: string } = {};

    if (!firstName.trim()) {
      errs.firstName = "First name is required.";
    }
    if (!lastName.trim()) {
      errs.lastName = "Last name is required.";
    }
    if (phone.trim()) {
      const digits = phone.replace(/\D/g, "");
      if (digits.length < 10) {
        errs.phone = "Enter a valid 10-digit US phone number or leave blank.";
      }
    }

    if (Object.keys(errs).length > 0) {
      setProfileErrors(errs);
      return;
    }

    const result = await updateProfile({ firstName, lastName, phone });
    if (result.ok) {
      setProfileErrors({});
      toast.success("Profile details updated", {
        description: `Saved changes for ${result.user.fullName}.`,
      });
    } else {
      toast.error(result.error);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError("");

    if (!currentPassword) {
      setPasswordError("Please enter your current password.");
      return;
    }
    if (newPassword.length < 12) {
      setPasswordError("New password must be at least 12 characters long.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("New password must differ from your current password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New password and confirmation do not match.");
      return;
    }

    const result = await changePassword({ currentPassword, newPassword });
    if (result.ok) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Password updated successfully", {
        description: "Your browser session remains active.",
      });
    } else {
      setPasswordError(result.error);
      toast.error(result.error);
    }
  };

  const handleSignOut = async () => {
    await logout();
    toast.info("Signed out of ShopMate Commerce");
    router.push("/");
  };

  const handleToggleNotification = (
    category: NotificationCategoryKey,
    channel: NotificationChannel,
    checked: boolean
  ) => {
    setPreference(category, channel, checked);
    toast.success("Preferences saved");
  };

  const handleDownloadDataExport = async () => {
    const exportedAtIso = new Date().toISOString();
    const dateStamp = exportedAtIso.slice(0, 10);

    let payload: unknown;
    if (IS_API_MODE) {
      try {
        payload = await apiGet("/v1/account/privacy/export", {
          realm: "customer",
        });
      } catch (err) {
        toast.error(getErrorMessage(err, "Unable to generate data export."));
        return;
      }
    } else {
      const customerOrders = getCustomerOrders(currentUser.email);
      const customerReturns = getCustomerReturns(
        currentUser.id,
        currentUser.email
      );
      const customerTickets = getCustomerTickets(
        currentUser.id,
        currentUser.email
      );
      const customerReviews = reviews.filter(
        (r) => r.customerId === currentUser.id
      );
      const wishlistProducts = PRODUCTS.filter((p) =>
        wishlistIds.includes(p.id)
      ).map((p) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
      }));

      payload = {
        exportedAt: exportedAtIso,
        jurisdiction: "US CCPA / CPRA",
        profile: {
          id: currentUser.id,
          email: currentUser.email,
          fullName: currentUser.fullName,
          phone: currentUser.phone ?? null,
          status: currentUser.status,
          createdAt: currentUser.createdAt,
          lastLoginAt: currentUser.lastLoginAt ?? null,
        },
        notificationPreferences: preferences,
        addresses,
        orders: customerOrders,
        returns: customerReturns,
        wishlist: wishlistProducts,
        reviews: customerReviews,
        supportTickets: customerTickets,
      };
    }

    const jsonString = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonString], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `shopmate-data-export-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    setLastExportTimestamp(exportedAtIso);
    toast.success("Personal data export downloaded", {
      description: `Saved shopmate-data-export-${dateStamp}.json`,
    });
  };

  const handleConfirmDeleteAccount = async () => {
    if (deleteConfirmText.trim() !== "DELETE") return;
    const result = await deleteAccount();
    if (result.ok) {
      setDeleteDialogOpen(false);
      toast.success("Your ShopMate account has been deleted");
      router.push("/");
    } else {
      toast.error(result.error);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
              Profile &amp; Privacy
            </h1>
            <p className="text-sm text-zinc-600">
              Manage your personal details, security settings, notification
              channels, and US privacy controls
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <StatusBadge status={currentUser.status} />
            <span className="text-xs text-zinc-500">
              Member since {formatDate(currentUser.createdAt)}
            </span>
          </div>
        </div>
      </div>

      {/* Portal Tabs */}
      <Tabs defaultValue="profile" className="space-y-6">
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-sm sm:w-fit">
          <TabsTrigger
            value="profile"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            <User className="size-3.5" />
            <span>Profile &amp; Security</span>
          </TabsTrigger>
          <TabsTrigger
            value="notifications"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            <Bell className="size-3.5" />
            <span>Notifications</span>
          </TabsTrigger>
          <TabsTrigger
            value="privacy"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            <Shield className="size-3.5" />
            <span>Privacy &amp; Data</span>
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Profile & Security */}
        <TabsContent value="profile" className="space-y-6">
          {/* Personal Information Card */}
          <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-zinc-900">
                  Personal Information
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Your name and contact details appear on receipts and shipping
                  labels.
                </p>
              </div>
              <StatusBadge status={currentUser.status} />
            </div>

            <form onSubmit={handleSaveProfile} className="mt-6 space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-first-name"
                    className="text-xs font-medium text-zinc-700"
                  >
                    First Name <span className="text-rose-600">*</span>
                  </label>
                  <Input
                    id="profile-first-name"
                    value={firstName}
                    onChange={(e) => {
                      setFirstName(e.target.value);
                      if (profileErrors.firstName) {
                        setProfileErrors((prev) => ({
                          ...prev,
                          firstName: undefined,
                        }));
                      }
                    }}
                    placeholder="Clara"
                  />
                  {profileErrors.firstName ? (
                    <p className="text-xs text-rose-600">
                      {profileErrors.firstName}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-last-name"
                    className="text-xs font-medium text-zinc-700"
                  >
                    Last Name <span className="text-rose-600">*</span>
                  </label>
                  <Input
                    id="profile-last-name"
                    value={lastName}
                    onChange={(e) => {
                      setLastName(e.target.value);
                      if (profileErrors.lastName) {
                        setProfileErrors((prev) => ({
                          ...prev,
                          lastName: undefined,
                        }));
                      }
                    }}
                    placeholder="Vance"
                  />
                  {profileErrors.lastName ? (
                    <p className="text-xs text-rose-600">
                      {profileErrors.lastName}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="profile-email"
                      className="text-xs font-medium text-zinc-700"
                    >
                      Email Address
                    </label>
                    <Badge className="border border-emerald-200 bg-emerald-50 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50">
                      <CheckCircle2 className="size-3" />
                      <span>Verified</span>
                    </Badge>
                  </div>
                  <Input
                    id="profile-email"
                    value={currentUser.email}
                    readOnly
                    aria-readonly="true"
                    className="cursor-not-allowed bg-zinc-50 text-zinc-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-phone"
                    className="text-xs font-medium text-zinc-700"
                  >
                    US Phone Number (Optional)
                  </label>
                  <Input
                    id="profile-phone"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      if (profileErrors.phone) {
                        setProfileErrors((prev) => ({
                          ...prev,
                          phone: undefined,
                        }));
                      }
                    }}
                    placeholder="(212) 555-0148"
                  />
                  {profileErrors.phone ? (
                    <p className="text-xs text-rose-600">
                      {profileErrors.phone}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-4">
                <span className="text-xs text-zinc-500">
                  Member since {formatDate(currentUser.createdAt)}
                </span>
                <Button
                  type="submit"
                  className="bg-indigo-600 text-white hover:bg-indigo-700"
                >
                  Save Changes
                </Button>
              </div>
            </form>
          </section>

          {/* Password & Security Card */}
          <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-600">
                  <KeyRound className="size-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-zinc-900">
                    Password &amp; Security
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Passwords require at least 12 characters to protect your
                    order history and saved addresses.
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowPasswords((v) => !v)}
                className="text-xs text-zinc-600 hover:text-zinc-900"
              >
                {showPasswords ? (
                  <>
                    <EyeOff className="size-3.5" />
                    <span>Hide Passwords</span>
                  </>
                ) : (
                  <>
                    <Eye className="size-3.5" />
                    <span>Show Passwords</span>
                  </>
                )}
              </Button>
            </div>

            <form onSubmit={handleUpdatePassword} className="mt-6 space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="current-password"
                  className="text-xs font-medium text-zinc-700"
                >
                  Current Password
                </label>
                <Input
                  id="current-password"
                  type={showPasswords ? "text" : "password"}
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    setPasswordError("");
                  }}
                  placeholder="Enter your current password"
                  autoComplete="current-password"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="new-password"
                    className="text-xs font-medium text-zinc-700"
                  >
                    New Password
                  </label>
                  <Input
                    id="new-password"
                    type={showPasswords ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setPasswordError("");
                    }}
                    placeholder="Minimum 12 characters"
                    autoComplete="new-password"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="confirm-password"
                    className="text-xs font-medium text-zinc-700"
                  >
                    Confirm New Password
                  </label>
                  <Input
                    id="confirm-password"
                    type={showPasswords ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setPasswordError("");
                    }}
                    placeholder="Re-enter new password"
                    autoComplete="new-password"
                  />
                </div>
              </div>

              {/* Live 12+ character checklist */}
              <div className="flex flex-wrap gap-3 rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 font-medium",
                    meetsLengthRule ? "text-emerald-700" : "text-zinc-500"
                  )}
                >
                  <Check
                    className={cn(
                      "size-3.5",
                      meetsLengthRule ? "text-emerald-600" : "text-zinc-400"
                    )}
                  />
                  <span>12+ characters</span>
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 font-medium",
                    differsFromCurrent ? "text-emerald-700" : "text-zinc-500"
                  )}
                >
                  <Check
                    className={cn(
                      "size-3.5",
                      differsFromCurrent ? "text-emerald-600" : "text-zinc-400"
                    )}
                  />
                  <span>Differs from current password</span>
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 font-medium",
                    matchesConfirm ? "text-emerald-700" : "text-zinc-500"
                  )}
                >
                  <Check
                    className={cn(
                      "size-3.5",
                      matchesConfirm ? "text-emerald-600" : "text-zinc-400"
                    )}
                  />
                  <span>Passwords match</span>
                </span>
              </div>

              {passwordError ? (
                <p className="text-xs font-medium text-rose-600">
                  {passwordError}
                </p>
              ) : null}

              <div className="flex justify-end">
                <Button
                  type="submit"
                  className="bg-indigo-600 text-white hover:bg-indigo-700"
                >
                  Update Password
                </Button>
              </div>
            </form>

            <Separator className="my-6" />

            {/* Compact Read-Only Active Session Summary */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-zinc-200 bg-zinc-50/70 px-4 py-3.5">
              <div className="flex items-start gap-3">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-600">
                  <Monitor className="size-4" />
                </div>
                <div className="space-y-0.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-zinc-900">
                      Active Browser Session
                    </span>
                    <Badge
                      variant="outline"
                      className="border-emerald-200 bg-emerald-50 text-[10px] font-medium text-emerald-700"
                    >
                      Current Device
                    </Badge>
                  </div>
                  <p className="text-zinc-500">
                    30-day customer refresh window · Signed in as{" "}
                    <span className="font-medium text-zinc-700">
                      {currentUser.email}
                    </span>
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSignOut}
                className="border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100"
              >
                <LogOut className="size-3.5" />
                <span>Sign Out</span>
              </Button>
            </div>
          </section>
        </TabsContent>

        {/* Tab 2: Notification Preferences */}
        <TabsContent value="notifications" className="space-y-6">
          <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-zinc-900">
                Notification Channels
              </h2>
              <p className="text-xs text-zinc-500">
                Choose how ShopMate Commerce reaches you for transactional and
                community updates.
              </p>
            </div>

            {!hasSavedPhone ? (
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
                No US phone number is currently saved on your profile. Add a
                phone number under{" "}
                <span className="font-semibold">Profile &amp; Security</span> to
                receive live carrier SMS alerts.
              </div>
            ) : null}

            <div className="mt-6 divide-y divide-zinc-200 rounded-xl border border-zinc-200">
              <div className="hidden grid-cols-12 items-center bg-zinc-50/70 px-5 py-3 text-xs font-semibold text-zinc-600 sm:grid">
                <div className="col-span-8">Notification Category</div>
                <div className="col-span-2 text-center">Email</div>
                <div className="col-span-2 text-center">SMS</div>
              </div>

              {categories.map((cat) => {
                const pref = preferences[cat.key];
                return (
                  <div
                    key={cat.key}
                    className="grid grid-cols-1 items-center gap-4 px-5 py-4 sm:grid-cols-12"
                  >
                    <div className="space-y-0.5 sm:col-span-8">
                      <p className="text-sm font-medium text-zinc-900">
                        {cat.title}
                      </p>
                      <p className="text-xs text-zinc-500">{cat.description}</p>
                    </div>

                    <div className="flex items-center justify-between gap-6 sm:col-span-4 sm:grid sm:grid-cols-2 sm:gap-0">
                      <div className="flex items-center justify-center gap-2">
                        <span className="text-xs text-zinc-500 sm:hidden">
                          Email
                        </span>
                        <Switch
                          checked={pref.email}
                          onCheckedChange={(checked) =>
                            handleToggleNotification(cat.key, "email", checked)
                          }
                          aria-label={`${cat.title} Email notifications`}
                        />
                      </div>

                      <div className="flex items-center justify-center gap-2">
                        <span className="text-xs text-zinc-500 sm:hidden">
                          SMS
                        </span>
                        <Switch
                          checked={pref.sms}
                          onCheckedChange={(checked) =>
                            handleToggleNotification(cat.key, "sms", checked)
                          }
                          aria-label={`${cat.title} SMS notifications`}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </TabsContent>

        {/* Tab 3: Privacy & Data (US CCPA / CPRA Controls) */}
        <TabsContent value="privacy" className="space-y-6">
          {/* Export Your Data Card */}
          <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-600">
                <ShieldCheck className="size-5" />
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-zinc-900">
                    Export Your Personal Data
                  </h2>
                  <Badge
                    variant="outline"
                    className="border-zinc-200 bg-zinc-50 text-[11px] font-medium text-zinc-700"
                  >
                    US CCPA / CPRA
                  </Badge>
                </div>
                <p className="max-w-2xl text-sm leading-relaxed text-zinc-600">
                  Under US CCPA / CPRA privacy rights, you can download a
                  portable machine-readable copy of your ShopMate Commerce
                  account archive—including your profile, US shipping addresses,
                  order history, return requests, wishlist, product reviews,
                  notification preferences, and support ticket threads.
                </p>
              </div>
            </div>

            {lastExportTimestamp ? (
              <div className="mt-5 flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
                <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                <span>
                  Data export generated on {formatDate(lastExportTimestamp)} (
                  <span className="font-mono">
                    shopmate-data-export-{lastExportTimestamp.slice(0, 10)}.json
                  </span>
                  ).
                </span>
              </div>
            ) : null}

            <div className="mt-6 flex justify-start">
              <Button
                type="button"
                onClick={handleDownloadDataExport}
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                <Download className="size-4" />
                <span>Download Data Export (JSON)</span>
              </Button>
            </div>
          </section>

          {/* Delete Account Danger Zone */}
          <section className="rounded-xl border border-rose-200 bg-rose-50/30 p-6 shadow-sm sm:p-8">
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-rose-100 text-rose-700">
                <AlertTriangle className="size-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold text-rose-950">
                  Delete Account (Danger Zone)
                </h2>
                <p className="max-w-2xl text-sm leading-relaxed text-rose-900/80">
                  Deleting your account immediately revokes active sessions and
                  anonymizes personal profile access across the Storefront and
                  Customer Portal, while retaining legally required order and tax
                  transaction records.
                </p>
              </div>
            </div>

            <div className="mt-6 flex justify-start">
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  setDeleteConfirmText("");
                  setDeleteDialogOpen(true);
                }}
              >
                Delete My Account
              </Button>
            </div>
          </section>
        </TabsContent>
      </Tabs>

      {/* Delete Account Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="p-6 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              Confirm Account Deletion
            </DialogTitle>
            <DialogDescription className="text-sm text-zinc-600">
              This will mark{" "}
              <span className="font-medium text-zinc-900">
                {currentUser.email}
              </span>{" "}
              as deleted and sign you out immediately. Type{" "}
              <span className="font-mono font-semibold text-rose-700">
                DELETE
              </span>{" "}
              below to continue.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-2">
            <label
              htmlFor="confirm-delete-input"
              className="text-xs font-medium text-zinc-700"
            >
              Type <span className="font-mono">DELETE</span> to confirm
            </label>
            <Input
              id="confirm-delete-input"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="DELETE"
              className="font-mono"
            />
          </div>

          <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteDialogOpen(false)}
              className="border-zinc-200"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteConfirmText.trim() !== "DELETE"}
              onClick={handleConfirmDeleteAccount}
            >
              Confirm Account Deletion
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

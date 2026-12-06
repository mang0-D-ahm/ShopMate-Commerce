"use client";

import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Globe,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Truck,
} from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { RestrictedAccessCard } from "@/components/admin/restricted-access-card";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAdminSystem } from "@/context/admin-system-context";
import { useAuth } from "@/context/auth-context";
import { isSuperAdmin } from "@/lib/commerce-rules";
import { formatMoney } from "@/lib/format";
import type { CarrierCode, ShippingMethod } from "@/types/commerce";

const TIMEZONE_OPTIONS = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
];

const CARRIERS: CarrierCode[] = ["USPS", "UPS", "FedEx", "DHL"];

export function SettingsSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-10 w-96 rounded-lg" />
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}

export function SettingsClient() {
  const { currentUser } = useAuth();
  const {
    storeSettings,
    updateGeneralSettings,
    updateCheckoutSettings,
    updateSecuritySettings,
    createShippingMethod,
    updateShippingMethod,
    toggleShippingMethod,
    deleteShippingMethod,
  } = useAdminSystem();

  // Tab 1: General drafts
  const [storeName, setStoreName] = React.useState(
    storeSettings.general.storeName
  );
  const [supportEmail, setSupportEmail] = React.useState(
    storeSettings.general.supportEmail
  );
  const [timezone, setTimezone] = React.useState(
    storeSettings.general.timezone
  );
  const [announcementEnabled, setAnnouncementEnabled] = React.useState(
    storeSettings.general.announcementEnabled
  );
  const [announcementText, setAnnouncementText] = React.useState(
    storeSettings.general.announcementText
  );

  // Tab 2: Checkout & Returns drafts
  const [paymentMode, setPaymentMode] = React.useState<
    "auto_paid" | "manual" | "random"
  >(storeSettings.checkout.defaultSimulatedPaymentMode);
  const [guestCheckout, setGuestCheckout] = React.useState(
    storeSettings.checkout.guestCheckoutEnabled
  );
  const [returnWindowDays, setReturnWindowDays] = React.useState(
    String(storeSettings.checkout.returnWindowDays)
  );

  // Tab 3: Shipping Method Dialog
  const [shipDialogOpen, setShipDialogOpen] = React.useState(false);
  const [editingShip, setEditingShip] = React.useState<ShippingMethod | null>(
    null
  );
  const [shipCarrier, setShipCarrier] = React.useState<CarrierCode>("UPS");
  const [shipName, setShipName] = React.useState("");
  const [shipEstDays, setShipEstDays] = React.useState("");
  const [shipPriceUsd, setShipPriceUsd] = React.useState("9.99");
  const [shipDesc, setShipDesc] = React.useState("");

  // Tab 4: Security & Privacy drafts
  const [staffMfaRequired, setStaffMfaRequired] = React.useState(
    storeSettings.security.staffMfaRequired
  );
  const [ccpaExportEnabled, setCcpaExportEnabled] = React.useState(
    storeSettings.security.ccpaExportEnabled
  );
  const [resetDialogOpen, setResetDialogOpen] = React.useState(false);
  const [resetAuthToo, setResetAuthToo] = React.useState(false);

  const activeRole = currentUser?.staffRole;

  if (!isSuperAdmin(activeRole)) {
    return (
      <RestrictedAccessCard
        role={activeRole}
        areaName="Store Settings"
        title="Super Admin Access Required"
        description="Modifying Store Settings, Shipping Rates, Checkout Rules, and Security/MFA policies is strictly restricted to Super Admin accounts."
      />
    );
  }

  const actor = {
    actorId: currentUser?.id,
    actorName: currentUser?.fullName ?? "Super Admin",
    actorRole: activeRole ?? ("super_admin" as const),
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await updateGeneralSettings(
      {
        storeName,
        supportEmail,
        timezone,
        currency: "USD",
        announcementEnabled,
        announcementText,
      },
      actor
    );
    if (res.ok) {
      toast.success("General settings saved", {
        description: "Audit log entry recorded.",
      });
    } else {
      toast.error(res.error);
    }
  };

  const handleSaveCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await updateCheckoutSettings(
      {
        defaultSimulatedPaymentMode: paymentMode,
        guestCheckoutEnabled: guestCheckout,
        returnWindowDays: Number(returnWindowDays),
      },
      actor
    );
    if (res.ok) {
      toast.success("Checkout & returns settings saved", {
        description: "Audit log entry recorded.",
      });
    } else {
      toast.error(res.error);
    }
  };

  const handleSaveSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await updateSecuritySettings(
      {
        minPasswordLength: 12,
        staffMfaRequired,
        customerSessionDays: 30,
        staffSessionHours: 8,
        ccpaExportEnabled,
      },
      actor
    );
    if (res.ok) {
      toast.success("Security & CCPA settings saved", {
        description: "Audit log entry recorded.",
      });
    } else {
      toast.error(res.error);
    }
  };

  const openCreateShipping = () => {
    setEditingShip(null);
    setShipCarrier("UPS");
    setShipName("");
    setShipEstDays("2–3 business days");
    setShipPriceUsd("12.99");
    setShipDesc("");
    setShipDialogOpen(true);
  };

  const openEditShipping = (m: ShippingMethod) => {
    setEditingShip(m);
    setShipCarrier(m.carrier);
    setShipName(m.name);
    setShipEstDays(m.estimatedDays);
    setShipPriceUsd((m.priceCents / 100).toFixed(2));
    setShipDesc(m.description ?? "");
    setShipDialogOpen(true);
  };

  const handleShippingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedUsd = Number(shipPriceUsd);
    if (Number.isNaN(parsedUsd) || parsedUsd < 0) {
      toast.error("Enter a valid non-negative USD price.");
      return;
    }

    const payload = {
      carrier: shipCarrier,
      name: shipName,
      estimatedDays: shipEstDays,
      priceCents: Math.round(parsedUsd * 100),
      description: shipDesc,
      isActive: editingShip?.isActive ?? true,
    };

    const res = editingShip
      ? await updateShippingMethod(editingShip.id, payload, actor)
      : await createShippingMethod(payload, actor);

    if (res.ok) {
      toast.success(
        editingShip
          ? `Updated ${res.data.name}`
          : `Added ${res.data.name}`
      );
      setShipDialogOpen(false);
    } else {
      toast.error(res.error);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Store Settings
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Configure US-only commerce defaults, simulated checkout rules,
          shipping rates, and platform security policies.
        </p>
      </div>

      <Tabs defaultValue="general" className="space-y-6">
        <TabsList className="h-auto flex-wrap rounded-xl border border-zinc-200 bg-white p-1.5 shadow-sm">
          <TabsTrigger
            value="general"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            <Globe className="size-3.5" />
            <span>General</span>
          </TabsTrigger>
          <TabsTrigger
            value="checkout"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            <CreditCard className="size-3.5" />
            <span>Checkout &amp; Returns</span>
          </TabsTrigger>
          <TabsTrigger
            value="shipping"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            <Truck className="size-3.5" />
            <span>Shipping Methods</span>
          </TabsTrigger>
          <TabsTrigger
            value="security"
            className="rounded-lg px-4 py-2 text-xs font-medium data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-active:bg-indigo-600 data-active:text-white"
          >
            <ShieldCheck className="size-3.5" />
            <span>Security &amp; Privacy</span>
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: General */}
        <TabsContent value="general">
          <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-zinc-900">
              General Storefront Configuration
            </h2>
            <form onSubmit={handleSaveGeneral} className="mt-5 space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-700">
                    Store Name <span className="text-rose-600">*</span>
                  </label>
                  <Input
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-700">
                    Support Email <span className="text-rose-600">*</span>
                  </label>
                  <Input
                    type="email"
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-700">
                    Operations Timezone
                  </label>
                  <Select value={timezone} onValueChange={setTimezone}>
                    <SelectTrigger className="w-full bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TIMEZONE_OPTIONS.map((tz) => (
                        <SelectItem key={tz} value={tz}>
                          {tz}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-zinc-700">
                      Store Currency
                    </label>
                    <Badge
                      variant="outline"
                      className="border-zinc-200 bg-zinc-50 text-[10px] text-zinc-600"
                    >
                      v1 Single-Currency Lock
                    </Badge>
                  </div>
                  <Input
                    value="USD ($) — United States Dollar"
                    readOnly
                    className="cursor-not-allowed bg-zinc-50 text-xs text-zinc-600"
                  />
                </div>
              </div>

              <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50/70 p-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-zinc-900">
                      Storefront Announcement Bar
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      Displays a promotional notice across storefront pages.
                    </p>
                  </div>
                  <Switch
                    checked={announcementEnabled}
                    onCheckedChange={setAnnouncementEnabled}
                  />
                </div>
                <Input
                  disabled={!announcementEnabled}
                  value={announcementText}
                  onChange={(e) => setAnnouncementText(e.target.value)}
                  placeholder="Announcement banner message"
                  className="bg-white text-xs"
                />
              </div>

              <div className="flex justify-end border-t border-zinc-100 pt-4">
                <Button
                  type="submit"
                  className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                >
                  Save General Settings
                </Button>
              </div>
            </form>
          </section>
        </TabsContent>

        {/* Tab 2: Checkout & Returns */}
        <TabsContent value="checkout">
          <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-zinc-900">
              Checkout &amp; Return Eligibility Policy
            </h2>
            <form onSubmit={handleSaveCheckout} className="mt-5 space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-700">
                    Default Simulated Payment Mode
                  </label>
                  <Select
                    value={paymentMode}
                    onValueChange={(v) =>
                      setPaymentMode(v as "auto_paid" | "manual" | "random")
                    }
                  >
                    <SelectTrigger className="w-full bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto_paid">
                        Auto Paid (No-Gateway Default)
                      </SelectItem>
                      <SelectItem value="manual">
                        Manual Unpaid (Pending Review)
                      </SelectItem>
                      <SelectItem value="random">
                        Random QA Outcome
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-700">
                    Return Eligibility Window (Days, 1–90)
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={90}
                    value={returnWindowDays}
                    onChange={(e) => setReturnWindowDays(e.target.value)}
                    className="font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50/70 px-4 py-3">
                <div>
                  <p className="text-xs font-semibold text-zinc-900">
                    Allow Guest Checkout
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    Shoppers can place orders without signing in and track via{" "}
                    <span className="font-mono">/track</span>.
                  </p>
                </div>
                <Switch
                  checked={guestCheckout}
                  onCheckedChange={setGuestCheckout}
                />
              </div>

              <div className="flex flex-wrap gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs">
                <Badge
                  variant="outline"
                  className="border-zinc-300 bg-white text-zinc-700"
                >
                  Tax Engine: Disabled ($0.00)
                </Badge>
                <Badge
                  variant="outline"
                  className="border-zinc-300 bg-white text-zinc-700"
                >
                  Promotions/Coupons: Out of Scope in v1
                </Badge>
              </div>

              <div className="flex justify-end border-t border-zinc-100 pt-4">
                <Button
                  type="submit"
                  className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                >
                  Save Checkout Settings
                </Button>
              </div>
            </form>
          </section>
        </TabsContent>

        {/* Tab 3: Shipping Methods */}
        <TabsContent value="shipping">
          <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-6 py-4">
              <div>
                <h2 className="text-base font-semibold text-zinc-900">
                  US Shipping Methods ({storeSettings.shippingMethods.length})
                </h2>
                <p className="text-xs text-zinc-500">
                  Flat-rate carrier tiers stored strictly in integer USD cents.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={openCreateShipping}
                className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
              >
                <Plus className="size-3.5" />
                <span>Add Shipping Method</span>
              </Button>
            </div>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-zinc-200 bg-zinc-50/70">
                    <TableHead className="px-6 text-xs font-semibold text-zinc-600">
                      Carrier
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Service Name
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-zinc-600">
                      Estimated Window
                    </TableHead>
                    <TableHead className="text-right text-xs font-semibold text-zinc-600">
                      Price
                    </TableHead>
                    <TableHead className="text-center text-xs font-semibold text-zinc-600">
                      Active
                    </TableHead>
                    <TableHead className="px-6 text-right text-xs font-semibold text-zinc-600">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {storeSettings.shippingMethods.map((method) => {
                    const active = method.isActive ?? true;
                    return (
                      <TableRow
                        key={method.id}
                        className="border-zinc-200 text-xs"
                      >
                        <TableCell className="px-6">
                          <Badge
                            variant="outline"
                            className="border-zinc-200 bg-zinc-50 font-semibold text-zinc-800"
                          >
                            {method.carrier}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-medium text-zinc-900">
                          <div>{method.name}</div>
                          {method.description ? (
                            <p className="text-[11px] font-normal text-zinc-500">
                              {method.description}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-zinc-600">
                          {method.estimatedDays}
                        </TableCell>
                        <TableCell className="text-right font-mono font-semibold text-zinc-900">
                          {formatMoney(method.priceCents)}
                        </TableCell>
                        <TableCell className="text-center">
                          <Switch
                            checked={active}
                            onCheckedChange={async () => {
                              const res = await toggleShippingMethod(
                                method.id,
                                actor
                              );
                              if (res.ok) {
                                toast.success(
                                  `${method.name} ${res.data.isActive ? "enabled" : "disabled"}`
                                );
                              }
                            }}
                            aria-label={`Toggle ${method.name}`}
                          />
                        </TableCell>
                        <TableCell className="px-6 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label={`Edit ${method.name}`}
                              onClick={() => openEditShipping(method)}
                              className="text-zinc-500 hover:text-indigo-600"
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label={`Delete ${method.name}`}
                              onClick={async () => {
                                const res = await deleteShippingMethod(
                                  method.id,
                                  actor
                                );
                                if (res.ok) {
                                  toast.info(`Removed ${method.name}`);
                                } else {
                                  toast.error(res.error);
                                }
                              }}
                              className="text-zinc-400 hover:text-rose-600"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </section>
        </TabsContent>

        {/* Tab 4: Security & Privacy */}
        <TabsContent value="security" className="space-y-6">
          <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-zinc-900">
              Security, Sessions &amp; US CCPA Privacy Controls
            </h2>

            <form onSubmit={handleSaveSecurity} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50/70 px-4 py-3 text-xs">
                  <div>
                    <p className="font-semibold text-zinc-900">
                      Minimum Password Policy
                    </p>
                    <p className="text-zinc-500">
                      Enforced on registration &amp; password changes
                    </p>
                  </div>
                  <Badge className="border border-emerald-200 bg-emerald-50 font-mono text-emerald-700 hover:bg-emerald-50">
                    <CheckCircle2 className="size-3" />
                    <span>12+ characters</span>
                  </Badge>
                </div>

                <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50/70 px-4 py-3 text-xs">
                  <div>
                    <p className="font-semibold text-zinc-900">
                      Session TTL Baseline
                    </p>
                    <p className="text-zinc-500">
                      Strict separate customer vs. staff cookies
                    </p>
                  </div>
                  <Badge
                    variant="outline"
                    className="border-zinc-200 bg-white font-mono text-zinc-700"
                  >
                    <Lock className="size-3" />
                    <span>Customer 30d / Staff 8h</span>
                  </Badge>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-zinc-200 px-4 py-3.5">
                <div>
                  <p className="text-xs font-semibold text-zinc-900">
                    Staff TOTP MFA Enforcement
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    Require 6-digit authenticator verification on all{" "}
                    <span className="font-mono">/admin/login</span> sessions.
                  </p>
                </div>
                <Switch
                  checked={staffMfaRequired}
                  onCheckedChange={setStaffMfaRequired}
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-zinc-200 px-4 py-3.5">
                <div>
                  <p className="text-xs font-semibold text-zinc-900">
                    US CCPA / CPRA Self-Service JSON Export
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    Allow customers to export account records from{" "}
                    <span className="font-mono">/account/profile</span>.
                  </p>
                </div>
                <Switch
                  checked={ccpaExportEnabled}
                  onCheckedChange={setCcpaExportEnabled}
                />
              </div>

              <div className="flex justify-end border-t border-zinc-100 pt-4">
                <Button
                  type="submit"
                  className="bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                >
                  Save Security Settings
                </Button>
              </div>
            </form>
          </section>

          {/* Danger Zone: Reset Demo Data */}
          <section className="rounded-xl border border-rose-200 bg-rose-50/40 p-6 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-rose-800">
                  <AlertTriangle className="size-4 shrink-0" />
                  <h3 className="text-sm font-semibold">Reset Demo Data</h3>
                </div>
                <p className="max-w-2xl text-xs leading-relaxed text-zinc-600">
                  Restore the entire ShopMate Commerce workspace (catalog,
                  inventory levels, orders, shipments, RMAs, support tickets, AI
                  logs, staff directory, settings, and customer preferences) back
                  to its pristine seeded state for QA or live demos.
                </p>
              </div>

              <Button
                type="button"
                variant="outline"
                onClick={() => setResetDialogOpen(true)}
                className="shrink-0 gap-1.5 border-rose-300 bg-white text-xs font-medium text-rose-700 hover:bg-rose-50 hover:text-rose-800"
              >
                <RotateCcw className="size-3.5" />
                <span>Reset Demo Data</span>
              </Button>
            </div>
          </section>
        </TabsContent>
      </Tabs>

      {/* Add / Edit Shipping Method Dialog */}
      <Dialog open={shipDialogOpen} onOpenChange={setShipDialogOpen}>
        <DialogContent className="p-6 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              {editingShip ? "Edit Shipping Method" : "Add Shipping Method"}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Rates are stored as integer USD cents for checkout calculation.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleShippingSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Carrier
                </label>
                <Select
                  value={shipCarrier}
                  onValueChange={(v) => setShipCarrier(v as CarrierCode)}
                >
                  <SelectTrigger className="w-full bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CARRIERS.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Price (USD) <span className="text-rose-600">*</span>
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={shipPriceUsd}
                  onChange={(e) => setShipPriceUsd(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Service Name <span className="text-rose-600">*</span>
              </label>
              <Input
                value={shipName}
                onChange={(e) => setShipName(e.target.value)}
                placeholder="Expedited Ground Saver"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Estimated Delivery Window{" "}
                <span className="text-rose-600">*</span>
              </label>
              <Input
                value={shipEstDays}
                onChange={(e) => setShipEstDays(e.target.value)}
                placeholder="2–3 business days"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Description (Optional)
              </label>
              <Input
                value={shipDesc}
                onChange={(e) => setShipDesc(e.target.value)}
                placeholder="Tracked US regional service"
              />
            </div>

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShipDialogOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                {editingShip ? "Save Changes" : "Create Method"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirm Reset Demo Data Dialog */}
      <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <DialogContent className="p-6 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
              <AlertTriangle className="size-5 text-rose-600" />
              <span>Reset all demo data?</span>
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed text-zinc-600">
              This clears all local modifications across cart, orders, returns,
              tickets, catalog, inventory, CMS, staff, AI telemetry, and customer
              books (<span className="font-mono">shopmate_*_v1</span>) and reloads
              the app cleanly.
            </DialogDescription>
          </DialogHeader>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-700">
            <input
              type="checkbox"
              checked={resetAuthToo}
              onChange={(e) => setResetAuthToo(e.target.checked)}
              className="size-4 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-600"
            />
            <span>
              Also clear active login session (
              <span className="font-mono">shopmate_auth_v1</span>)
            </span>
          </label>

          <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setResetDialogOpen(false)}
              className="border-zinc-200"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                const keysToClear = [
                  "shopmate_cart_v1",
                  "shopmate_shipping_method_v1",
                  "shopmate_orders_v1",
                  "shopmate_returns_v1",
                  "shopmate_tickets_v1",
                  "shopmate_catalog_v1",
                  "shopmate_inventory_v1",
                  "shopmate_content_v1",
                  "shopmate_admin_system_v1",
                  "shopmate_ai_v1",
                  "shopmate_wishlist_v1",
                  "shopmate_addresses_v1",
                  "shopmate_reviews_v1",
                  "shopmate_notification_prefs_v1",
                  "shopmate_registered_users_v1",
                  "shopmate_customer_overrides_v1",
                ];
                try {
                  for (const key of keysToClear) {
                    window.localStorage.removeItem(key);
                  }
                  for (const key of Object.keys(window.localStorage)) {
                    if (
                      key.startsWith("shopmate_") &&
                      key.endsWith("_v1") &&
                      key !== "shopmate_auth_v1"
                    ) {
                      window.localStorage.removeItem(key);
                    }
                  }
                  if (resetAuthToo) {
                    window.localStorage.removeItem("shopmate_auth_v1");
                  }
                } catch {
                  // Ignore storage errors cleanly
                }
                setResetDialogOpen(false);
                toast.success("Demo data reset to pristine seeded state", {
                  description: "Reloading ShopMate Commerce...",
                });
                window.setTimeout(() => {
                  window.location.reload();
                }, 600);
              }}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              Confirm Reset &amp; Reload
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

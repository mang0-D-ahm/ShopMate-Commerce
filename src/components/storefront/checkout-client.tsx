"use client";

import { cn } from "cn";
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  Lock,
  MapPin,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/context/auth-context";
import { useCart } from "@/context/cart-context";
import {
  type SimulatedPaymentMode,
  useOrders,
} from "@/context/orders-context";
import { apiGet, IS_API_MODE } from "@/lib/api-client";
import { formatMoney } from "@/lib/format";
import { US_STATES } from "@/lib/us-states";
import type { ShippingMethod } from "@/types/commerce";

interface CheckoutClientProps {
  shippingMethods: ShippingMethod[];
}

interface CheckoutFormState {
  email: string;
  fullName: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
}

type CheckoutFormErrors = Partial<Record<keyof CheckoutFormState, string>>;

const INITIAL_FORM: CheckoutFormState = {
  email: "",
  fullName: "",
  phone: "",
  line1: "",
  line2: "",
  city: "",
  state: "",
  postalCode: "",
};

const PAYMENT_MODES: {
  id: SimulatedPaymentMode;
  label: string;
  description: string;
}[] = [
  {
    id: "auto_paid",
    label: "Auto Paid",
    description:
      "Immediately marks simulated payment as Paid and confirms the order.",
  },
  {
    id: "manual",
    label: "Manual (Unpaid)",
    description:
      "Creates the order in Pending status with Unpaid payment state for manual review.",
  },
  {
    id: "random",
    label: "Random (QA)",
    description:
      "Cycles predictably across Paid, Pending, Authorized, and Failed payment outcomes.",
  },
];

function validateForm(form: CheckoutFormState): CheckoutFormErrors {
  const errors: CheckoutFormErrors = {};
  const email = form.email.trim();
  if (!email) {
    errors.email = "Email address is required for order confirmation.";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "Enter a valid email address.";
  }

  if (!form.fullName.trim()) {
    errors.fullName = "Full name is required.";
  }
  if (!form.line1.trim()) {
    errors.line1 = "Street address is required.";
  }
  if (!form.city.trim()) {
    errors.city = "City is required.";
  }
  if (!form.state.trim()) {
    errors.state = "Select a US state.";
  }
  if (!/^\d{5}$/.test(form.postalCode.trim())) {
    errors.postalCode = "Enter a valid 5-digit US ZIP code.";
  }

  return errors;
}

export function CheckoutClient({
  shippingMethods: initialShippingMethods,
}: CheckoutClientProps) {
  const router = useRouter();
  const { currentUser } = useAuth();
  const {
    items,
    subtotalCents,
    selectedShippingMethodId,
    setSelectedShippingMethodId,
    clearCart,
  } = useCart();
  const { placeOrder } = useOrders();

  const [shippingMethods, setShippingMethods] = React.useState<ShippingMethod[]>(
    initialShippingMethods
  );

  React.useEffect(() => {
    if (!IS_API_MODE) return;
    let cancelled = false;
    void apiGet<ShippingMethod[]>("/v1/store/shipping-methods", {
      realm: "customer",
    })
      .then((res) => {
        if (!cancelled && res.length > 0) {
          setShippingMethods(res);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const [rawForm, setForm] = React.useState<CheckoutFormState>(INITIAL_FORM);
  const [errors, setErrors] = React.useState<CheckoutFormErrors>({});
  const [paymentMode, setPaymentMode] =
    React.useState<SimulatedPaymentMode>("auto_paid");
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const form = React.useMemo<CheckoutFormState>(
    () =>
      currentUser && currentUser.userType === "customer"
        ? {
            ...rawForm,
            email: rawForm.email || currentUser.email,
            fullName: rawForm.fullName || currentUser.fullName,
            phone: rawForm.phone || currentUser.phone || "",
          }
        : rawForm,
    [rawForm, currentUser]
  );

  const idempotencyKeyRef = React.useRef<string | null>(null);
  const cartSignature = React.useMemo(
    () => items.map((i) => `${i.variantId}:${i.quantity}`).join("|"),
    [items]
  );

  React.useEffect(() => {
    idempotencyKeyRef.current = null;
  }, [cartSignature]);

  const selectedShipping =
    shippingMethods.find((m) => m.id === selectedShippingMethodId) ??
    shippingMethods[0];
  const shippingCents = selectedShipping?.priceCents ?? 0;
  const totalCents = subtotalCents + shippingCents;

  const updateField = <K extends keyof CheckoutFormState>(
    field: K,
    value: CheckoutFormState[K]
  ) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleFillDemoAddress = () => {
    setForm({
      email: "customer@example.com",
      fullName: "Clara Vance",
      phone: "(212) 555-0148",
      line1: "418 Mercer St",
      line2: "Apt 4B",
      city: "New York",
      state: "NY",
      postalCode: "10013",
    });
    setErrors({});
    toast.info("Demo US address filled");
  };

  const handlePlaceOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;

    const validationErrors = validateForm(form);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      toast.error("Please review the highlighted checkout fields.");
      return;
    }

    setIsSubmitting(true);

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = `idem-${Date.now()}-${cartSignature}`;
    }

    // Brief realistic async submit feedback while keeping idempotency lock
    await new Promise((resolve) => window.setTimeout(resolve, 250));

    const result = await placeOrder({
      idempotencyKey: idempotencyKeyRef.current,
      customerId:
        currentUser?.userType === "customer"
          ? currentUser.id
          : form.email.trim().toLowerCase() === "customer@example.com"
            ? "cust-01"
            : "guest",
      customerEmail: form.email,
      customerName: form.fullName,
      shippingAddress: {
        label: "Shipping",
        fullName: form.fullName.trim(),
        line1: form.line1.trim(),
        line2: form.line2.trim() || undefined,
        city: form.city.trim(),
        state: form.state.trim(),
        postalCode: form.postalCode.trim(),
        country: "US",
        phone: form.phone.trim() || "(000) 000-0000",
      },
      shippingMethodId: selectedShipping.id,
      items,
      paymentMode,
    });

    if (!result.ok) {
      setIsSubmitting(false);
      toast.error(result.error);
      return;
    }

    await clearCart();
    toast.success(`Order ${result.order.orderNumber} placed`, {
      description: `Simulated payment: ${result.order.paymentStatus.toUpperCase()}`,
    });
    router.push(`/checkout/confirmation/${result.order.orderNumber}`);
  };

  if (items.length === 0 && !isSubmitting) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
        <div className="flex size-14 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
          <ShoppingBag className="size-6" />
        </div>
        <h1 className="mt-4 text-xl font-semibold text-zinc-900">
          Your cart is empty
        </h1>
        <p className="mt-1.5 max-w-md text-sm text-zinc-600">
          Add products to your shopping cart before proceeding to checkout.
        </p>
        <Button
          asChild
          size="lg"
          className="mt-6 h-11 bg-indigo-600 px-6 text-white hover:bg-indigo-700"
        >
          <Link href="/search">
            <span>Browse Catalog</span>
            <ArrowRight className="size-4" />
          </Link>
        </Button>
      </div>
    );
  }

  const activePaymentModeInfo =
    PAYMENT_MODES.find((m) => m.id === paymentMode) ?? PAYMENT_MODES[0];

  return (
    <form
      onSubmit={handlePlaceOrder}
      noValidate
      className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12"
    >
      {/* Left Column (lg:col-span-7): Structured Checkout Form Cards */}
      <div className="space-y-6 lg:col-span-7">
        {/* Card 1: Contact & US Shipping Address */}
        <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex size-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                <MapPin className="size-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-zinc-900">
                  1. Contact &amp; US Shipping Address
                </h2>
                <p className="text-xs text-zinc-500">
                  We currently ship to all 50 US states and DC.
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleFillDemoAddress}
              className="border-zinc-200 text-xs text-zinc-700 hover:bg-zinc-50"
            >
              <Sparkles className="size-3.5 text-indigo-600" />
              <span>Fill Demo US Address</span>
            </Button>
          </div>

          <Separator className="my-5" />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="checkout-email"
                className="text-xs font-medium text-zinc-700"
              >
                Email Address <span className="text-rose-600">*</span>
              </label>
              <Input
                id="checkout-email"
                type="email"
                autoComplete="email"
                value={form.email}
                onChange={(e) => updateField("email", e.target.value)}
                placeholder="customer@example.com"
                aria-invalid={Boolean(errors.email)}
                className="h-10 bg-white"
              />
              {errors.email ? (
                <p className="text-xs text-rose-600">{errors.email}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="checkout-fullname"
                className="text-xs font-medium text-zinc-700"
              >
                Full Name <span className="text-rose-600">*</span>
              </label>
              <Input
                id="checkout-fullname"
                type="text"
                autoComplete="name"
                value={form.fullName}
                onChange={(e) => updateField("fullName", e.target.value)}
                placeholder="Clara Vance"
                aria-invalid={Boolean(errors.fullName)}
                className="h-10 bg-white"
              />
              {errors.fullName ? (
                <p className="text-xs text-rose-600">{errors.fullName}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="checkout-phone"
                className="text-xs font-medium text-zinc-700"
              >
                Phone <span className="text-zinc-400">(optional)</span>
              </label>
              <Input
                id="checkout-phone"
                type="tel"
                autoComplete="tel"
                value={form.phone}
                onChange={(e) => updateField("phone", e.target.value)}
                placeholder="(212) 555-0148"
                className="h-10 bg-white"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="checkout-line1"
                className="text-xs font-medium text-zinc-700"
              >
                Street Address <span className="text-rose-600">*</span>
              </label>
              <Input
                id="checkout-line1"
                type="text"
                autoComplete="address-line1"
                value={form.line1}
                onChange={(e) => updateField("line1", e.target.value)}
                placeholder="418 Mercer St"
                aria-invalid={Boolean(errors.line1)}
                className="h-10 bg-white"
              />
              {errors.line1 ? (
                <p className="text-xs text-rose-600">{errors.line1}</p>
              ) : null}
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="checkout-line2"
                className="text-xs font-medium text-zinc-700"
              >
                Apartment, Suite, etc.{" "}
                <span className="text-zinc-400">(optional)</span>
              </label>
              <Input
                id="checkout-line2"
                type="text"
                autoComplete="address-line2"
                value={form.line2}
                onChange={(e) => updateField("line2", e.target.value)}
                placeholder="Apt 4B"
                className="h-10 bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="checkout-city"
                className="text-xs font-medium text-zinc-700"
              >
                City <span className="text-rose-600">*</span>
              </label>
              <Input
                id="checkout-city"
                type="text"
                autoComplete="address-level2"
                value={form.city}
                onChange={(e) => updateField("city", e.target.value)}
                placeholder="New York"
                aria-invalid={Boolean(errors.city)}
                className="h-10 bg-white"
              />
              {errors.city ? (
                <p className="text-xs text-rose-600">{errors.city}</p>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="checkout-state"
                  className="text-xs font-medium text-zinc-700"
                >
                  State <span className="text-rose-600">*</span>
                </label>
                <Select
                  value={form.state}
                  onValueChange={(value) => updateField("state", value)}
                >
                  <SelectTrigger
                    id="checkout-state"
                    aria-invalid={Boolean(errors.state)}
                    className="h-10 w-full bg-white"
                  >
                    <SelectValue placeholder="State" />
                  </SelectTrigger>
                  <SelectContent className="max-h-72 bg-white">
                    {US_STATES.map((st) => (
                      <SelectItem key={st.code} value={st.code}>
                        {st.code} — {st.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.state ? (
                  <p className="text-xs text-rose-600">{errors.state}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="checkout-zip"
                  className="text-xs font-medium text-zinc-700"
                >
                  ZIP Code <span className="text-rose-600">*</span>
                </label>
                <Input
                  id="checkout-zip"
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  autoComplete="postal-code"
                  value={form.postalCode}
                  onChange={(e) =>
                    updateField(
                      "postalCode",
                      e.target.value.replace(/[^\d]/g, "").slice(0, 5)
                    )
                  }
                  placeholder="10013"
                  aria-invalid={Boolean(errors.postalCode)}
                  className="h-10 bg-white font-mono"
                />
                {errors.postalCode ? (
                  <p className="text-xs text-rose-600">{errors.postalCode}</p>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        {/* Card 2: Shipping Method */}
        <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Truck className="size-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-900">
                2. Shipping Method
              </h2>
              <p className="text-xs text-zinc-500">
                Dispatched from the nearest stocked US warehouse.
              </p>
            </div>
          </div>

          <Separator className="my-5" />

          <div role="radiogroup" aria-label="Shipping method" className="space-y-2.5">
            {shippingMethods.map((method) => {
              const selected = method.id === selectedShipping.id;
              return (
                <button
                  key={method.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setSelectedShippingMethodId(method.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-4 rounded-lg border px-4 py-3.5 text-left transition-all",
                    selected
                      ? "border-indigo-600 bg-indigo-50/50 shadow-2xs"
                      : "border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={cn(
                        "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                        selected
                          ? "border-indigo-600 bg-indigo-600"
                          : "border-zinc-300 bg-white"
                      )}
                    >
                      {selected ? (
                        <span className="size-1.5 rounded-full bg-white" />
                      ) : null}
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-zinc-900">
                        {method.name}{" "}
                        <span className="font-mono text-xs font-medium text-zinc-500">
                          ({method.carrier})
                        </span>
                      </p>
                      <p className="text-xs text-zinc-600">
                        Estimated delivery: {method.estimatedDays}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-sm font-semibold text-zinc-900">
                    {formatMoney(method.priceCents)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Card 3: Simulated Payment (v1 No-Gateway Mode) */}
        <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <ShieldCheck className="size-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-900">
                3. Simulated Payment (v1 No-Gateway Mode)
              </h2>
              <p className="text-xs text-zinc-500">
                Real card processing is out of scope in v1 — no payment card is
                required.
              </p>
            </div>
          </div>

          <Separator className="my-5" />

          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-1.5 sm:grid-cols-3">
              {PAYMENT_MODES.map((mode) => {
                const active = paymentMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setPaymentMode(mode.id)}
                    className={cn(
                      "rounded-md px-3 py-2 text-xs font-medium transition-all",
                      active
                        ? "bg-white text-indigo-600 shadow-xs ring-1 ring-zinc-200"
                        : "text-zinc-600 hover:text-zinc-900"
                    )}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-start gap-2 rounded-lg border border-zinc-200/80 bg-zinc-50/70 px-3.5 py-2.5 text-xs text-zinc-600">
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-indigo-600" />
              <span>{activePaymentModeInfo.description}</span>
            </div>
          </div>
        </section>
      </div>

      {/* Right Column (lg:col-span-5): Sticky Order Review Card */}
      <aside className="lg:col-span-5">
        <div className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm lg:sticky lg:top-24">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-zinc-900">
              Order Review
            </h2>
            <Link
              href="/cart"
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              Edit Cart
            </Link>
          </div>

          <div className="max-h-72 divide-y divide-zinc-100 overflow-y-auto pr-1">
            {items.map((item) => (
              <div
                key={item.variantId}
                className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"
              >
                <div className="relative size-14 shrink-0 overflow-hidden rounded-md border border-zinc-200 bg-zinc-50">
                  <Image
                    src={item.imageUrl}
                    alt={item.productName}
                    fill
                    sizes="56px"
                    className="object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-900">
                    {item.productName}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {item.variantTitle} · Qty{" "}
                    <span className="font-mono font-medium text-zinc-700">
                      {item.quantity}
                    </span>
                  </p>
                </div>
                <span className="shrink-0 font-mono text-sm font-semibold text-zinc-900">
                  {formatMoney(item.unitPriceCents * item.quantity)}
                </span>
              </div>
            ))}
          </div>

          <Separator />

          <div className="space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-zinc-600">Subtotal</span>
              <span className="font-mono font-medium text-zinc-900">
                {formatMoney(subtotalCents)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-600">
                Shipping ({selectedShipping.name})
              </span>
              <span className="font-mono font-medium text-zinc-900">
                {formatMoney(shippingCents)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-zinc-600">
                <span>Tax</span>
                <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500">
                  v1: no tax
                </span>
              </span>
              <span className="font-mono text-zinc-600">$0.00</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-600">Discounts</span>
              <span className="font-mono text-zinc-600">$0.00</span>
            </div>

            <Separator className="my-1" />

            <div className="flex items-center justify-between pt-1">
              <span className="text-base font-semibold text-zinc-900">
                Total
              </span>
              <span className="font-mono text-xl font-semibold text-zinc-900">
                {formatMoney(totalCents)}
              </span>
            </div>
          </div>

          <Button
            type="submit"
            size="lg"
            disabled={isSubmitting}
            className="h-11 w-full bg-indigo-600 text-sm font-medium text-white shadow-xs hover:bg-indigo-700"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>Placing Order...</span>
              </>
            ) : (
              <>
                <Lock className="size-4" />
                <span>Place Order · {formatMoney(totalCents)}</span>
              </>
            )}
          </Button>

          <p className="text-center text-xs text-zinc-500">
            Idempotency-protected submission · No card charge occurs in v1.
          </p>
        </div>
      </aside>
    </form>
  );
}

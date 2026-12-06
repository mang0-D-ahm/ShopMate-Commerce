"use client";

import { CheckCircle2, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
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
import { useAuth } from "@/context/auth-context";
import { useAddresses } from "@/hooks/use-addresses";
import { US_STATES } from "@/lib/us-states";
import type { Address } from "@/types/commerce";

interface AddressFormValues {
  label: string;
  fullName: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  phone: string;
  isDefault: boolean;
}

const EMPTY_FORM: AddressFormValues = {
  label: "",
  fullName: "",
  line1: "",
  line2: "",
  city: "",
  state: "NY",
  postalCode: "",
  phone: "",
  isDefault: false,
};

type FormErrors = Partial<Record<keyof AddressFormValues, string>>;

function validateAddressForm(values: AddressFormValues): FormErrors {
  const errors: FormErrors = {};

  if (!values.fullName.trim()) {
    errors.fullName = "Recipient full name is required.";
  }
  if (!values.line1.trim()) {
    errors.line1 = "Street address is required.";
  }
  if (!values.city.trim()) {
    errors.city = "City is required.";
  }
  if (!US_STATES.some((s) => s.code === values.state.trim().toUpperCase())) {
    errors.state = "Select a valid US state or DC.";
  }
  if (!/^\d{5}$/.test(values.postalCode.trim())) {
    errors.postalCode = "Enter a valid 5-digit US ZIP code (e.g. 10013).";
  }
  const phoneDigits = values.phone.replace(/\D/g, "");
  if (phoneDigits.length < 10) {
    errors.phone = "Enter a valid 10-digit US phone number.";
  }

  return errors;
}

export function AddressesSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="mt-2 h-4 w-72" />
      </div>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <Skeleton className="h-52 rounded-xl" />
        <Skeleton className="h-52 rounded-xl" />
      </div>
    </div>
  );
}

export function AddressesClient() {
  const { currentUser } = useAuth();
  const {
    addresses,
    addAddress,
    updateAddress,
    deleteAddress,
    setDefaultAddress,
  } = useAddresses();

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingAddress, setEditingAddress] = React.useState<Address | null>(
    null
  );
  const [formValues, setFormValues] =
    React.useState<AddressFormValues>(EMPTY_FORM);
  const [errors, setErrors] = React.useState<FormErrors>({});

  const [deleteTarget, setDeleteTarget] = React.useState<Address | null>(null);

  const openAddDialog = () => {
    setEditingAddress(null);
    setFormValues({
      ...EMPTY_FORM,
      fullName: currentUser?.fullName ?? "",
      phone: currentUser?.phone ?? "",
      isDefault: addresses.length === 0,
    });
    setErrors({});
    setFormOpen(true);
  };

  const openEditDialog = (addr: Address) => {
    setEditingAddress(addr);
    setFormValues({
      label: addr.label ?? "",
      fullName: addr.fullName,
      line1: addr.line1,
      line2: addr.line2 ?? "",
      city: addr.city,
      state: addr.state,
      postalCode: addr.postalCode,
      phone: addr.phone,
      isDefault: addr.isDefault,
    });
    setErrors({});
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors = validateAddressForm(formValues);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    if (editingAddress) {
      const result = await updateAddress(editingAddress.id, {
        label: formValues.label,
        fullName: formValues.fullName,
        line1: formValues.line1,
        line2: formValues.line2,
        city: formValues.city,
        state: formValues.state,
        postalCode: formValues.postalCode,
        phone: formValues.phone,
        isDefault: formValues.isDefault,
      });
      if (result.ok) {
        toast.success("Shipping address updated");
        setFormOpen(false);
      } else {
        toast.error(result.error);
      }
      return;
    }

    const result = await addAddress({
      label: formValues.label,
      fullName: formValues.fullName,
      line1: formValues.line1,
      line2: formValues.line2,
      city: formValues.city,
      state: formValues.state,
      postalCode: formValues.postalCode,
      phone: formValues.phone,
      isDefault: formValues.isDefault,
    });

    if (result.ok) {
      toast.success("Shipping address added");
      setFormOpen(false);
    } else {
      toast.error(result.error);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const deleted = await deleteAddress(deleteTarget.id);
    if (deleted) {
      toast.success("Shipping address deleted");
    } else {
      toast.error("Unable to delete address");
    }
    setDeleteTarget(null);
  };

  const handleSetDefault = async (addr: Address) => {
    const ok = await setDefaultAddress(addr.id);
    if (ok) {
      toast.success(
        `${addr.label || addr.line1} set as your default shipping address`
      );
    }
  };

  const updateField = <K extends keyof AddressFormValues>(
    field: K,
    value: AddressFormValues[K]
  ) => {
    setFormValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Shipping Addresses
          </h1>
          <p className="text-sm text-zinc-600">
            Manage US delivery destinations for faster checkout across all 50
            states and DC.
          </p>
        </div>

        <Button
          type="button"
          onClick={openAddDialog}
          className="bg-indigo-600 text-white hover:bg-indigo-700"
        >
          <Plus className="size-4" />
          <span>Add Address</span>
        </Button>
      </div>

      {addresses.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white px-6 py-16 text-center shadow-sm">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-500">
            <MapPin className="size-5" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-zinc-900">
            No saved shipping addresses
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-zinc-500">
            Add your home or studio US shipping address for one-click selection
            during checkout.
          </p>
          <Button
            type="button"
            onClick={openAddDialog}
            className="mt-6 bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <Plus className="size-4" />
            <span>Add Address</span>
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {addresses.map((addr) => (
            <div
              key={addr.id}
              className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 shadow-sm"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    {addr.label ? (
                      <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
                        {addr.label}
                      </p>
                    ) : null}
                    <h2 className="text-base font-semibold text-zinc-900">
                      {addr.fullName}
                    </h2>
                  </div>

                  {addr.isDefault ? (
                    <Badge className="border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-50">
                      <CheckCircle2 className="size-3" />
                      <span>Default</span>
                    </Badge>
                  ) : null}
                </div>

                <div className="space-y-0.5 text-sm text-zinc-600">
                  <p>{addr.line1}</p>
                  {addr.line2 ? <p>{addr.line2}</p> : null}
                  <p>
                    {addr.city}, {addr.state}{" "}
                    <span className="font-mono text-zinc-800">
                      {addr.postalCode}
                    </span>
                  </p>
                  <p className="pt-1 text-xs text-zinc-500">
                    United States · {addr.phone}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openEditDialog(addr)}
                  className="border-zinc-200 text-zinc-700 hover:bg-zinc-50"
                >
                  <Pencil className="size-3.5" />
                  <span>Edit</span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDeleteTarget(addr)}
                  className="border-zinc-200 text-zinc-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash2 className="size-3.5" />
                  <span>Delete</span>
                </Button>

                {!addr.isDefault ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleSetDefault(addr)}
                    className="ml-auto text-xs font-semibold text-indigo-600 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    Set as Default
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Address Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto p-6 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              {editingAddress ? "Edit Shipping Address" : "Add US Address"}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              All shipments are fulfilled across the 50 US states and District
              of Columbia.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Address Label (Optional)
                </label>
                <Input
                  value={formValues.label}
                  onChange={(e) => updateField("label", e.target.value)}
                  placeholder="Home Loft, Studio, Office..."
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700">
                  Recipient Full Name <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={formValues.fullName}
                  onChange={(e) => updateField("fullName", e.target.value)}
                  placeholder="Clara Vance"
                />
                {errors.fullName ? (
                  <p className="text-xs text-rose-600">{errors.fullName}</p>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Street Address <span className="text-rose-600">*</span>
              </label>
              <Input
                value={formValues.line1}
                onChange={(e) => updateField("line1", e.target.value)}
                placeholder="418 Mercer St"
              />
              {errors.line1 ? (
                <p className="text-xs text-rose-600">{errors.line1}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                Apt, Suite, Unit (Optional)
              </label>
              <Input
                value={formValues.line2}
                onChange={(e) => updateField("line2", e.target.value)}
                placeholder="Apt 4B"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-6">
              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-medium text-zinc-700">
                  City <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={formValues.city}
                  onChange={(e) => updateField("city", e.target.value)}
                  placeholder="New York"
                />
                {errors.city ? (
                  <p className="text-xs text-rose-600">{errors.city}</p>
                ) : null}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-medium text-zinc-700">
                  State <span className="text-rose-600">*</span>
                </label>
                <Select
                  value={formValues.state}
                  onValueChange={(value) => updateField("state", value)}
                >
                  <SelectTrigger className="w-full bg-white">
                    <SelectValue placeholder="Select state" />
                  </SelectTrigger>
                  <SelectContent>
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

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-medium text-zinc-700">
                  5-Digit ZIP <span className="text-rose-600">*</span>
                </label>
                <Input
                  value={formValues.postalCode}
                  onChange={(e) => updateField("postalCode", e.target.value)}
                  placeholder="10013"
                  maxLength={5}
                  inputMode="numeric"
                  className="font-mono"
                />
                {errors.postalCode ? (
                  <p className="text-xs text-rose-600">{errors.postalCode}</p>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700">
                US Phone Number <span className="text-rose-600">*</span>
              </label>
              <Input
                value={formValues.phone}
                onChange={(e) => updateField("phone", e.target.value)}
                placeholder="(212) 555-0148"
              />
              {errors.phone ? (
                <p className="text-xs text-rose-600">{errors.phone}</p>
              ) : null}
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-700">
              <input
                type="checkbox"
                checked={formValues.isDefault}
                onChange={(e) => updateField("isDefault", e.target.checked)}
                className="size-4 rounded border-zinc-300 text-indigo-600 accent-indigo-600"
              />
              <span>Set as default shipping address</span>
            </label>

            <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setFormOpen(false)}
                className="border-zinc-200"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                {editingAddress ? "Save Changes" : "Save Address"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="p-6 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-zinc-900">
              Delete Shipping Address?
            </DialogTitle>
            <DialogDescription className="text-sm text-zinc-600">
              Are you sure you want to remove{" "}
              <span className="font-medium text-zinc-900">
                {deleteTarget?.label || deleteTarget?.line1}
              </span>{" "}
              ({deleteTarget?.city}, {deleteTarget?.state}) from your address
              book?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              className="border-zinc-200"
            >
              Keep Address
            </Button>
            <Button
              type="button"
              onClick={handleConfirmDelete}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              Delete Address
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

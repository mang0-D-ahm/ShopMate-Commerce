"use client";

import { ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCart, type AddCartItemInput } from "@/context/cart-context";
import { formatMoney } from "@/lib/format";

interface SampleCartButtonProps {
  item: AddCartItemInput;
}

export function SampleCartButton({ item }: SampleCartButtonProps) {
  const { addItem, setIsDrawerOpen } = useCart();

  const handleAdd = () => {
    addItem(item);
    toast.success("Added to shopping bag", {
      description: `${item.productName} (${formatMoney(item.unitPriceCents)})`,
      action: {
        label: "Open Bag",
        onClick: () => setIsDrawerOpen(true),
      },
    });
  };

  return (
    <Button variant="outline" size="sm" onClick={handleAdd}>
      <ShoppingBag className="size-3.5 text-indigo-600" />
      <span>Add Sample Product to Cart</span>
    </Button>
  );
}
